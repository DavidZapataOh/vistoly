-- Prioritize time-sensitive radar mail and allow larger drain claims.
-- Backward compatible: additive function replace only.
-- Currently deployed drain code still calls claim_due_messages with the old argument list.
-- Do not edit migrations 0001 through 0015.

drop function if exists public.claim_due_messages(integer, text, integer, timestamptz);

create or replace function public.claim_due_messages(
  p_limit integer,
  p_worker text,
  p_lease_seconds integer,
  p_now timestamptz default now(),
  p_priority_only boolean default false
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
      and (
        coalesce(p_priority_only, false) = false
        or m.template_key in ('radar_slot_found', 'radar_charge_link')
      )
    order by
      case
        when m.template_key in ('radar_slot_found', 'radar_charge_link') then 0
        else 1
      end,
      m.scheduled_for nulls first,
      m.id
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

revoke all on function public.claim_due_messages(integer, text, integer, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.claim_due_messages(integer, text, integer, timestamptz, boolean)
  to service_role;
