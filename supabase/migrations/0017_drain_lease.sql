-- Exclusive drain lease so overlapping cron invocations do not send the same backlog.
-- Backward compatible: additive table and functions only.
-- Do not edit migrations 0001 through 0016.

create table if not exists public.drain_leases (
  lease_key text primary key,
  worker text not null,
  leased_until timestamptz not null
);

alter table public.drain_leases enable row level security;
alter table public.drain_leases force row level security;
revoke all on table public.drain_leases from public, anon, authenticated;
grant all on table public.drain_leases to service_role;

create or replace function public.try_acquire_drain_lease(
  p_worker text,
  p_lease_seconds integer,
  p_now timestamptz default now()
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  acquired boolean := false;
begin
  if p_worker is null or btrim(p_worker) = '' then
    raise exception 'p_worker is required' using errcode = 'check_violation';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 15 or p_lease_seconds > 300 then
    raise exception 'p_lease_seconds must be between 15 and 300' using errcode = 'check_violation';
  end if;

  insert into public.drain_leases (lease_key, worker, leased_until)
  values ('messages', p_worker, p_now + make_interval(secs => p_lease_seconds))
  on conflict (lease_key) do update
    set worker = excluded.worker,
        leased_until = excluded.leased_until
    where public.drain_leases.leased_until < p_now
       or public.drain_leases.worker = p_worker;

  select exists (
    select 1
    from public.drain_leases
    where lease_key = 'messages'
      and worker = p_worker
      and leased_until >= p_now
  ) into acquired;

  return acquired;
end;
$$;

create or replace function public.release_drain_lease(p_worker text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.drain_leases
  where lease_key = 'messages'
    and worker = p_worker;
$$;

revoke all on function public.try_acquire_drain_lease(text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.try_acquire_drain_lease(text, integer, timestamptz)
  to service_role;
revoke all on function public.release_drain_lease(text)
  from public, anon, authenticated;
grant execute on function public.release_drain_lease(text)
  to service_role;
