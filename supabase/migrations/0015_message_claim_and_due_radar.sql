-- Message drain leases and due-radar counts.
-- Backward compatible: additive columns and functions only.
-- Currently deployed drain code ignores the new columns.
-- Do not edit migrations 0001 through 0014.

alter table public.message_log
  add column if not exists claimed_until timestamptz,
  add column if not exists claimed_by text;

create index if not exists message_log_claim_due_idx
  on public.message_log (status, scheduled_for, claimed_until)
  where status in ('queued', 'failed');

create or replace function public.count_due_radar_subscriptions(
  p_now timestamptz default now()
)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.radar_subscriptions s
  where s.status in ('active', 'cooldown')
    and (s.next_check_at is null or s.next_check_at <= p_now)
    and (s.status <> 'cooldown' or s.cooldown_until is null or s.cooldown_until <= p_now)
    and (s.claimed_until is null or s.claimed_until < p_now);
$$;

revoke all on function public.count_due_radar_subscriptions(timestamptz)
  from public, anon, authenticated;
grant execute on function public.count_due_radar_subscriptions(timestamptz)
  to service_role;

create or replace function public.claim_due_messages(
  p_limit integer,
  p_worker text,
  p_lease_seconds integer,
  p_now timestamptz default now()
)
returns setof public.message_log
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'p_limit must be between 1 and 500'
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
    select m.id
    from public.message_log m
    where m.status in ('queued', 'failed')
      and (m.scheduled_for is null or m.scheduled_for <= p_now)
      and (m.claimed_until is null or m.claimed_until < p_now)
    order by m.scheduled_for nulls first, m.id
    limit p_limit
    for update skip locked
  )
  update public.message_log m
  set claimed_until = p_now + make_interval(secs => p_lease_seconds),
      claimed_by = p_worker
  from due
  where m.id = due.id
  returning m.*;
end;
$$;

revoke all on function public.claim_due_messages(integer, text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_due_messages(integer, text, integer, timestamptz)
  to service_role;
