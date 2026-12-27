-- Phase 3 Block 1: AIS radar subscriptions, append-only radar events,
-- WhatsApp inbound idempotency, and one-time COP 100,000 radar billing.
-- Do not edit migrations 0001 through 0009.

alter table public.profiles
  add column if not exists phone_hash text;

create unique index if not exists profiles_phone_hash_uidx
  on public.profiles (phone_hash)
  where phone_hash is not null;

-- Table-level UPDATE would otherwise let authenticated rewrite phone_hash.
revoke update on table public.profiles from authenticated;
grant update (id, email, phone_enc, created_at) on table public.profiles to authenticated;
revoke update (phone_hash) on table public.profiles from authenticated, anon, public;
-- Existing 0001 already created orders_one_radar_paid_per_group_idx and
-- travel_groups.radar_paid_at; this migration adds the named unique index
-- requested for Phase 3, the atomic order helper, and radar_paid_at on pay.

-- ---------------------------------------------------------------------------
-- radar_subscriptions
-- ---------------------------------------------------------------------------

create table public.radar_subscriptions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null unique references public.travel_groups (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'paused' check (
    status in (
      'active',
      'paused',
      'cooldown',
      'awaiting_confirmation',
      'rescheduled',
      'revoked',
      'error'
    )
  ),
  mode text not null default 'alert_only' check (mode in ('alert_only', 'auto_confirm')),
  country_code text not null default 'es-co',
  consulate_facility_id integer not null default 25,
  asc_facility_id integer not null default 26,
  needs_asc boolean not null default true,
  schedule_id text not null,
  current_appointment_date date not null,
  target_min_date date not null,
  target_max_date date not null,
  ais_email_enc text,
  ais_password_enc text,
  ais_session_enc text,
  proxy_session_id text,
  checks_last_24h integer not null default 0,
  logins_last_24h integer not null default 0,
  consecutive_empty_count integer not null default 0,
  last_checked_at timestamptz,
  next_check_at timestamptz,
  cooldown_until timestamptz,
  last_verified_date date,
  pending_slot_date date,
  pending_slot_time text,
  pending_asc_date date,
  pending_asc_time text,
  pending_expires_at timestamptz,
  mandate_consent_id uuid references public.consent_logs (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint radar_subscriptions_date_range check (target_min_date <= target_max_date)
);

create index radar_subscriptions_owner_id_idx on public.radar_subscriptions (owner_id);
create index radar_subscriptions_due_idx
  on public.radar_subscriptions (status, next_check_at)
  where status in ('active', 'cooldown');

alter table public.radar_subscriptions enable row level security;
alter table public.radar_subscriptions force row level security;

create policy radar_subscriptions_select_own on public.radar_subscriptions
  for select to authenticated
  using (owner_id = (select auth.uid()));

revoke all on table public.radar_subscriptions from public, anon, authenticated;
grant select (
  id,
  group_id,
  owner_id,
  status,
  mode,
  country_code,
  consulate_facility_id,
  asc_facility_id,
  needs_asc,
  schedule_id,
  current_appointment_date,
  target_min_date,
  target_max_date,
  checks_last_24h,
  logins_last_24h,
  consecutive_empty_count,
  last_checked_at,
  next_check_at,
  cooldown_until,
  last_verified_date,
  pending_slot_date,
  pending_slot_time,
  pending_asc_date,
  pending_asc_time,
  pending_expires_at,
  mandate_consent_id,
  created_at,
  updated_at
) on table public.radar_subscriptions to authenticated;
grant all on table public.radar_subscriptions to service_role;

-- ---------------------------------------------------------------------------
-- radar_events: append-only audit timeline
-- ---------------------------------------------------------------------------

create table public.radar_events (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.radar_subscriptions (id) on delete cascade,
  event_type text not null check (
    event_type in (
      'mandate_granted',
      'check_ok',
      'check_empty',
      'slot_found',
      'confirmation_sent',
      'confirmation_accepted',
      'confirmation_declined',
      'reschedule_verified',
      'reschedule_failed',
      'soft_ban_cooldown',
      'circuit_breaker_engaged',
      'parser_error',
      'paused',
      'revoked',
      'charge_created',
      'charge_skipped_already_paid'
    )
  ),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index radar_events_subscription_created_idx
  on public.radar_events (subscription_id, created_at desc);

alter table public.radar_events enable row level security;
alter table public.radar_events force row level security;

create policy radar_events_select_own on public.radar_events
  for select to authenticated
  using (
    exists (
      select 1
      from public.radar_subscriptions s
      where s.id = radar_events.subscription_id
        and s.owner_id = (select auth.uid())
    )
  );

revoke all on table public.radar_events from public, anon, authenticated;
grant select on table public.radar_events to authenticated;
grant all on table public.radar_events to service_role;

create or replace function public.reject_radar_events_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Allow ON DELETE CASCADE from radar_subscriptions / travel_groups / profiles.
  -- Direct UPDATE or DELETE by clients remains blocked; authenticated has no
  -- UPDATE/DELETE grant, and service_role cascade runs at trigger depth > 1.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'radar_events is append-only'
    using errcode = 'integrity_constraint_violation';
end;
$$;

create trigger radar_events_no_update
before update on public.radar_events
for each row execute function public.reject_radar_events_mutation();

create trigger radar_events_no_delete
before delete on public.radar_events
for each row execute function public.reject_radar_events_mutation();

revoke all on function public.reject_radar_events_mutation() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- whatsapp_inbound_events: webhook idempotency, service_role only
-- ---------------------------------------------------------------------------

create table public.whatsapp_inbound_events (
  provider_message_id text primary key,
  from_phone_hash text not null,
  payload_type text not null,
  action_key text,
  processed_at timestamptz not null default now()
);

alter table public.whatsapp_inbound_events enable row level security;
alter table public.whatsapp_inbound_events force row level security;

revoke all on table public.whatsapp_inbound_events from public, anon, authenticated;
grant all on table public.whatsapp_inbound_events to service_role;

-- ---------------------------------------------------------------------------
-- One-time paid radar order per group
-- ---------------------------------------------------------------------------

create unique index if not exists orders_one_paid_radar_per_group_uidx
  on public.orders (group_id)
  where kind = 'radar' and status = 'pagado';

create or replace function public.create_or_get_radar_order(
  p_group_id uuid,
  p_people_count integer,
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

  if group_row.radar_paid_at is not null then
    return jsonb_build_object('status', 'already_paid');
  end if;

  select * into paid_order
  from public.orders
  where group_id = p_group_id
    and kind = 'radar'
    and status = 'pagado'
  limit 1;

  if found then
    update public.travel_groups
    set radar_paid_at = coalesce(radar_paid_at, now())
    where id = p_group_id;
    return jsonb_build_object(
      'status', 'already_paid',
      'order_id', paid_order.id
    );
  end if;

  select * into pending_order
  from public.orders
  where group_id = p_group_id
    and kind = 'radar'
    and status = 'pendiente'
  order by created_at desc, id desc
  limit 1;

  if found then
    return jsonb_build_object(
      'status', 'pending',
      'order_id', pending_order.id,
      'reference', pending_order.reference,
      'amount_cop', pending_order.amount_cop,
      'people_count', pending_order.people_count
    );
  end if;

  insert into public.orders (
    group_id,
    kind,
    amount_cop,
    people_count,
    reference,
    status,
    provider
  )
  values (
    p_group_id,
    'radar',
    100000,
    p_people_count,
    p_reference,
    'pendiente',
    'bold'
  )
  returning * into created_order;

  return jsonb_build_object(
    'status', 'created',
    'order_id', created_order.id,
    'reference', created_order.reference,
    'amount_cop', created_order.amount_cop,
    'people_count', created_order.people_count
  );
end;
$$;

revoke all on function public.create_or_get_radar_order(uuid, integer, text)
  from public, anon, authenticated;
grant execute on function public.create_or_get_radar_order(uuid, integer, text)
  to service_role;

-- Keep Bold payment semantics from 0009 and set radar_paid_at atomically.
create or replace function public.mark_order_paid(
  p_order_id uuid,
  p_provider_tx_id text,
  p_amount_in_cents integer,
  p_raw_event_id text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  current_status text;
  current_kind text;
  current_group uuid;
begin
  select status, kind, group_id
    into current_status, current_kind, current_group
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'pedido no encontrado'
      using errcode = 'no_data_found';
  end if;

  if current_status = 'pagado' then
    return 'already_paid';
  end if;

  if current_status not in ('pendiente', 'fallido') then
    return current_status;
  end if;

  update public.orders
  set status = 'pagado'
  where id = p_order_id
    and status in ('pendiente', 'fallido');

  insert into public.payments (order_id, provider_tx_id, status, amount_in_cents, raw_event_id, provider)
  values (p_order_id, p_provider_tx_id, 'APPROVED', p_amount_in_cents, p_raw_event_id, 'bold')
  on conflict (provider_tx_id, status) do nothing;

  if current_kind = 'ds160' then
    update public.applications
    set status = 'pagado'
    where group_id = current_group
      and status in ('escaner', 'expediente', 'ds160_listo');
  end if;

  if current_kind = 'radar' then
    update public.travel_groups
    set radar_paid_at = coalesce(radar_paid_at, now())
    where id = current_group;
  end if;

  return 'paid';
end;
$$;

revoke all on function public.mark_order_paid(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.mark_order_paid(uuid, text, integer, text) to service_role;

create or replace function public.set_radar_paid_at_on_order_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.kind = 'radar' and new.status = 'pagado' and (tg_op = 'INSERT' or old.status is distinct from 'pagado') then
    update public.travel_groups
    set radar_paid_at = coalesce(radar_paid_at, now())
    where id = new.group_id;
  end if;
  return new;
end;
$$;

drop trigger if exists set_radar_paid_at_on_order_paid on public.orders;
create trigger set_radar_paid_at_on_order_paid
after insert or update of status on public.orders
for each row execute function public.set_radar_paid_at_on_order_paid();

revoke all on function public.set_radar_paid_at_on_order_paid() from public, anon, authenticated;
