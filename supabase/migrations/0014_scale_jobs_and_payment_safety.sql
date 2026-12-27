-- Scale, reliability, and payment-safety primitives.
-- Backward compatible: additive columns, tables, indexes, and functions only.
-- Currently deployed code ignores the new columns and continues to work.
-- Do not edit migrations 0001 through 0013.

-- ---------------------------------------------------------------------------
-- Radar claiming so overlapping cron runs cannot process the same subscription
-- ---------------------------------------------------------------------------

alter table public.radar_subscriptions
  add column if not exists claimed_until timestamptz,
  add column if not exists claimed_by text;

create index if not exists radar_subscriptions_claim_due_idx
  on public.radar_subscriptions (status, next_check_at, claimed_until)
  where status in ('active', 'cooldown');

create index if not exists radar_subscriptions_pending_expiry_idx
  on public.radar_subscriptions (pending_expires_at)
  where status = 'awaiting_confirmation';

create or replace function public.claim_due_radar_subscriptions(
  p_limit integer,
  p_worker text,
  p_lease_seconds integer,
  p_now timestamptz default now()
)
returns setof public.radar_subscriptions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100'
      using errcode = 'check_violation';
  end if;
  if p_worker is null or btrim(p_worker) = '' then
    raise exception 'p_worker is required'
      using errcode = 'check_violation';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 15 or p_lease_seconds > 600 then
    raise exception 'p_lease_seconds must be between 15 and 600'
      using errcode = 'check_violation';
  end if;

  return query
  with due as (
    select s.id
    from public.radar_subscriptions s
    where s.status in ('active', 'cooldown')
      and (s.next_check_at is null or s.next_check_at <= p_now)
      and (s.status <> 'cooldown' or s.cooldown_until is null or s.cooldown_until <= p_now)
      and (s.claimed_until is null or s.claimed_until < p_now)
    order by s.next_check_at nulls first, s.id
    limit p_limit
    for update skip locked
  )
  update public.radar_subscriptions s
  set claimed_until = p_now + make_interval(secs => p_lease_seconds),
      claimed_by = p_worker,
      updated_at = p_now
  from due
  where s.id = due.id
  returning s.*;
end;
$$;

revoke all on function public.claim_due_radar_subscriptions(integer, text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_due_radar_subscriptions(integer, text, integer, timestamptz)
  to service_role;

create or replace function public.release_radar_claim(
  p_subscription_id uuid,
  p_worker text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.radar_subscriptions
  set claimed_until = null,
      claimed_by = null
  where id = p_subscription_id
    and (p_worker is null or claimed_by = p_worker);
end;
$$;

revoke all on function public.release_radar_claim(uuid, text)
  from public, anon, authenticated;
grant execute on function public.release_radar_claim(uuid, text)
  to service_role;

create or replace function public.expire_pending_radar_slots(
  p_now timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expired_count integer := 0;
  expired_row record;
begin
  for expired_row in
    update public.radar_subscriptions
    set status = 'active',
        pending_slot_date = null,
        pending_slot_time = null,
        pending_asc_date = null,
        pending_asc_time = null,
        pending_expires_at = null,
        next_check_at = p_now,
        claimed_until = null,
        claimed_by = null,
        updated_at = p_now
    where status = 'awaiting_confirmation'
      and pending_expires_at is not null
      and pending_expires_at <= p_now
    returning id
  loop
    insert into public.radar_events (subscription_id, event_type, payload)
    values (
      expired_row.id,
      'confirmation_declined',
      jsonb_build_object('reason', 'pending_expired')
    );
    expired_count := expired_count + 1;
  end loop;

  return expired_count;
end;
$$;

revoke all on function public.expire_pending_radar_slots(timestamptz)
  from public, anon, authenticated;
grant execute on function public.expire_pending_radar_slots(timestamptz)
  to service_role;

create or replace function public.radar_fleet_counts()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'active_count', count(*) filter (where status in ('active', 'awaiting_confirmation')),
    'cooldown_count', count(*) filter (where status = 'cooldown')
  )
  from public.radar_subscriptions;
$$;

revoke all on function public.radar_fleet_counts()
  from public, anon, authenticated;
grant execute on function public.radar_fleet_counts()
  to service_role;

-- ---------------------------------------------------------------------------
-- Durable background jobs with retries. Runs on the existing Supabase project.
-- Trigger.dev can drain the same table later when TRIGGER_SECRET_KEY is set.
-- ---------------------------------------------------------------------------

create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (
    status in ('queued', 'running', 'succeeded', 'failed', 'dead')
  ),
  attempts integer not null default 0,
  max_attempts integer not null default 8,
  run_after timestamptz not null default now(),
  locked_until timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists background_jobs_due_idx
  on public.background_jobs (status, run_after, locked_until);

alter table public.background_jobs enable row level security;
alter table public.background_jobs force row level security;

revoke all on table public.background_jobs from public, anon, authenticated;
grant all on table public.background_jobs to service_role;

create or replace function public.claim_background_jobs(
  p_limit integer,
  p_worker text,
  p_lease_seconds integer,
  p_now timestamptz default now()
)
returns setof public.background_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100'
      using errcode = 'check_violation';
  end if;

  return query
  with due as (
    select j.id
    from public.background_jobs j
    where (
        (j.status in ('queued', 'failed') and j.run_after <= p_now)
        or (j.status = 'running' and j.locked_until is not null and j.locked_until < p_now)
      )
      and (j.locked_until is null or j.locked_until < p_now)
    order by j.run_after, j.id
    limit p_limit
    for update skip locked
  )
  update public.background_jobs j
  set status = 'running',
      locked_until = p_now + make_interval(secs => p_lease_seconds),
      locked_by = p_worker,
      attempts = j.attempts + 1,
      updated_at = p_now
  from due
  where j.id = due.id
  returning j.*;
end;
$$;

revoke all on function public.claim_background_jobs(integer, text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_background_jobs(integer, text, integer, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- Application rate limiting stored in Postgres (no new paid service)
-- ---------------------------------------------------------------------------

create table if not exists public.rate_limit_buckets (
  bucket_key text primary key,
  window_start timestamptz not null,
  hit_count integer not null default 0
);

alter table public.rate_limit_buckets enable row level security;
alter table public.rate_limit_buckets force row level security;

revoke all on table public.rate_limit_buckets from public, anon, authenticated;
grant all on table public.rate_limit_buckets to service_role;

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer,
  p_now timestamptz default now()
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_row public.rate_limit_buckets%rowtype;
begin
  if p_key is null or btrim(p_key) = '' then
    raise exception 'rate limit key is required'
      using errcode = 'check_violation';
  end if;
  if p_limit is null or p_limit < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'invalid rate limit parameters'
      using errcode = 'check_violation';
  end if;

  insert into public.rate_limit_buckets (bucket_key, window_start, hit_count)
  values (p_key, p_now, 1)
  on conflict (bucket_key) do update
    set window_start = case
          when public.rate_limit_buckets.window_start + make_interval(secs => p_window_seconds) <= p_now
            then p_now
          else public.rate_limit_buckets.window_start
        end,
        hit_count = case
          when public.rate_limit_buckets.window_start + make_interval(secs => p_window_seconds) <= p_now
            then 1
          else public.rate_limit_buckets.hit_count + 1
        end
  returning * into current_row;

  return current_row.hit_count <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- Payment integrity: reuse a pending DS-160 order instead of creating another
-- ---------------------------------------------------------------------------

create or replace function public.create_or_get_ds160_order(
  p_group_id uuid,
  p_people_count integer,
  p_amount_cop integer,
  p_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  group_row public.travel_groups%rowtype;
  paid_order public.orders%rowtype;
  pending_order public.orders%rowtype;
  created_order public.orders%rowtype;
begin
  if p_people_count is null or p_people_count < 1 or p_people_count > 6 then
    raise exception 'people_count must be between 1 and 6'
      using errcode = 'check_violation';
  end if;
  if p_amount_cop is null or p_amount_cop < 0 then
    raise exception 'amount_cop must be >= 0'
      using errcode = 'check_violation';
  end if;
  if p_reference is null or btrim(p_reference) = '' then
    raise exception 'reference is required'
      using errcode = 'check_violation';
  end if;

  select * into group_row
  from public.travel_groups
  where id = p_group_id
  for update;

  if not found then
    raise exception 'group not found'
      using errcode = 'no_data_found';
  end if;

  select * into paid_order
  from public.orders
  where group_id = p_group_id
    and kind = 'ds160'
    and status = 'pagado'
  order by created_at desc, id desc
  limit 1;

  -- A paid DS-160 order blocks a second charge. A COP 0 second attempt still
  -- needs its own order so access can be unlocked without Bold.
  if found and p_amount_cop > 0 then
    return jsonb_build_object(
      'status', 'already_paid',
      'order_id', paid_order.id,
      'reference', paid_order.reference,
      'amount_cop', paid_order.amount_cop,
      'payment_link', paid_order.payment_link
    );
  end if;

  select * into pending_order
  from public.orders
  where group_id = p_group_id
    and kind = 'ds160'
    and status = 'pendiente'
  order by created_at desc, id desc
  limit 1;

  if found then
    if pending_order.amount_cop is distinct from p_amount_cop
       or pending_order.people_count is distinct from p_people_count then
      update public.orders
      set amount_cop = p_amount_cop,
          people_count = p_people_count,
          payment_link = case
            when pending_order.amount_cop is distinct from p_amount_cop then null
            else pending_order.payment_link
          end
      where id = pending_order.id
      returning * into pending_order;
    end if;
    return jsonb_build_object(
      'status', 'pending',
      'order_id', pending_order.id,
      'reference', pending_order.reference,
      'amount_cop', pending_order.amount_cop,
      'people_count', pending_order.people_count,
      'payment_link', pending_order.payment_link
    );
  end if;

  insert into public.orders (
    group_id, kind, amount_cop, people_count, reference, status, provider
  )
  values (
    p_group_id, 'ds160', p_amount_cop, p_people_count, p_reference, 'pendiente', 'bold'
  )
  returning * into created_order;

  return jsonb_build_object(
    'status', 'created',
    'order_id', created_order.id,
    'reference', created_order.reference,
    'amount_cop', created_order.amount_cop,
    'people_count', created_order.people_count,
    'payment_link', created_order.payment_link
  );
end;
$$;

revoke all on function public.create_or_get_ds160_order(uuid, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.create_or_get_ds160_order(uuid, integer, integer, text)
  to service_role;

alter table public.payment_events
  add column if not exists processed_at timestamptz;

create index if not exists orders_pending_created_idx
  on public.orders (status, created_at, id)
  where status = 'pendiente';

create index if not exists message_log_queued_due_idx
  on public.message_log (status, scheduled_for)
  where status = 'queued';

create index if not exists vault_documents_retention_idx
  on public.vault_documents (expires_at, kind);
