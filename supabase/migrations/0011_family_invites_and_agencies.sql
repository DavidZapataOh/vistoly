-- Phase 3 Block 2: family invite tokens, adult privacy progress, 6-member lock,
-- B2B2C agencies, 90-day attribution, and commission ledger.
-- Do not edit migrations 0001 through 0010.

-- ---------------------------------------------------------------------------
-- Harden the existing 6-member cap with a row lock on travel_groups
-- ---------------------------------------------------------------------------

create or replace function public.enforce_group_member_limit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  member_count integer;
begin
  perform 1
  from public.travel_groups
  where id = new.group_id
  for update;

  select count(*) into member_count
  from public.group_members
  where group_id = new.group_id;

  if member_count >= 6 then
    raise exception 'a group admits at most 6 members'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_group_member_limit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Adult companions own their traveler and application rows
-- ---------------------------------------------------------------------------

drop policy if exists applications_select_own on public.applications;
create policy applications_select_own on public.applications
  for select to authenticated
  using (public.owns_traveler(traveler_id));

drop policy if exists applications_insert_own on public.applications;
create policy applications_insert_own on public.applications
  for insert to authenticated
  with check (public.owns_traveler(traveler_id));

drop policy if exists applications_update_own on public.applications;
create policy applications_update_own on public.applications
  for update to authenticated
  using (public.owns_traveler(traveler_id))
  with check (public.owns_traveler(traveler_id));

drop policy if exists travel_groups_select_own on public.travel_groups;
create policy travel_groups_select_own on public.travel_groups
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (
      select 1
      from public.group_members gm
      join public.travelers t on t.id = gm.traveler_id
      where gm.group_id = travel_groups.id
        and t.owner_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- group_invites: SHA-256 token hashes only; raw tokens never stored
-- ---------------------------------------------------------------------------

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.travel_groups (id) on delete cascade,
  invited_by uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique,
  role text not null default 'acompanante' check (role in ('acompanante')),
  invited_label text,
  accepted_by uuid references public.profiles (id),
  accepted_traveler_id uuid references public.travelers (id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index group_invites_group_id_idx on public.group_invites (group_id, created_at desc);
create index group_invites_invited_by_idx on public.group_invites (invited_by);

alter table public.group_invites enable row level security;
alter table public.group_invites force row level security;

create policy group_invites_select_owner on public.group_invites
  for select to authenticated
  using (public.is_group_owner(group_id));

create policy group_invites_insert_owner on public.group_invites
  for insert to authenticated
  with check (
    public.is_group_owner(group_id)
    and invited_by = (select auth.uid())
  );

create policy group_invites_update_owner on public.group_invites
  for update to authenticated
  using (public.is_group_owner(group_id))
  with check (public.is_group_owner(group_id));

revoke all on table public.group_invites from public, anon, authenticated;
grant select, insert, update on table public.group_invites to authenticated;
grant all on table public.group_invites to service_role;

-- ---------------------------------------------------------------------------
-- group_member_progress: privacy-isolated status for group members and owner
-- ---------------------------------------------------------------------------

create or replace function public.is_group_participant(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.travel_groups g
    where g.id = p_group_id
      and g.owner_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.group_members gm
    join public.travelers t on t.id = gm.traveler_id
    where gm.group_id = p_group_id
      and t.owner_id = (select auth.uid())
  );
$$;

revoke all on function public.is_group_participant(uuid) from public, anon;
grant execute on function public.is_group_participant(uuid) to authenticated, service_role;

create or replace function public.group_member_progress_rows()
returns table (
  group_id uuid,
  traveler_id uuid,
  role text,
  is_minor boolean,
  display_name text,
  application_status text,
  completion_percent integer,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    gm.group_id,
    gm.traveler_id,
    gm.role,
    gm.is_minor,
    case
      when gm.role = 'titular' then 'Titular'
      when gm.is_minor then 'Menor'
      else coalesce(nullif(btrim(invite.invited_label), ''), 'Acompañante')
    end as display_name,
    latest.status as application_status,
    case
      when coalesce((latest.ds160_progress ->> 'chapters_total')::integer, 0) <= 0 then 0
      else least(
        100,
        round(
          (
            coalesce((latest.ds160_progress ->> 'chapters_done')::numeric, 0)
            / (latest.ds160_progress ->> 'chapters_total')::numeric
          ) * 100
        )::integer
      )
    end as completion_percent,
    coalesce(latest.last_activity_at, gm.created_at) as updated_at
  from public.group_members gm
  left join lateral (
    select gi.invited_label
    from public.group_invites gi
    where gi.accepted_traveler_id = gm.traveler_id
    order by gi.created_at desc
    limit 1
  ) invite on true
  left join lateral (
    select a.status, a.ds160_progress, a.last_activity_at
    from public.applications a
    where a.group_id = gm.group_id
      and a.traveler_id = gm.traveler_id
    order by a.created_at desc, a.id desc
    limit 1
  ) latest on true
  where public.is_group_participant(gm.group_id);
$$;

revoke all on function public.group_member_progress_rows() from public, anon;
grant execute on function public.group_member_progress_rows() to authenticated, service_role;

create view public.group_member_progress
with (security_invoker = false, security_barrier = true)
as
select
  group_id,
  traveler_id,
  role,
  is_minor,
  display_name,
  application_status,
  completion_percent,
  updated_at
from public.group_member_progress_rows();

revoke all on table public.group_member_progress from public, anon, authenticated;
grant select on table public.group_member_progress to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- agencies, membership, attribution, commissions
-- ---------------------------------------------------------------------------

create table public.agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  rnt_number text not null unique,
  referral_code text not null unique,
  commission_rate_bps integer not null default 1500
    check (commission_rate_bps between 500 and 4000),
  brand_accent_hex text
    check (brand_accent_hex is null or brand_accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create table public.agency_members (
  agency_id uuid not null references public.agencies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'agent')),
  created_at timestamptz not null default now(),
  primary key (agency_id, user_id)
);

create index agency_members_user_id_idx on public.agency_members (user_id);

alter table public.travel_groups
  add column if not exists attributed_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'travel_groups_agency_id_fkey'
  ) then
    alter table public.travel_groups
      add constraint travel_groups_agency_id_fkey
      foreign key (agency_id) references public.agencies (id) on delete set null;
  end if;
end;
$$;

create index if not exists travel_groups_agency_id_idx
  on public.travel_groups (agency_id)
  where agency_id is not null;

create table public.agency_commissions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete cascade,
  order_id uuid not null unique references public.orders (id) on delete cascade,
  group_id uuid not null references public.travel_groups (id) on delete cascade,
  order_amount_cop integer not null check (order_amount_cop >= 0),
  commission_rate_bps integer not null,
  commission_cop integer not null check (commission_cop >= 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'void')),
  created_at timestamptz not null default now()
);

create index agency_commissions_agency_id_idx
  on public.agency_commissions (agency_id, created_at desc);

create or replace function public.is_agency_member(p_agency_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.agency_members m
    where m.agency_id = p_agency_id
      and m.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_agency_member(uuid) from public, anon;
grant execute on function public.is_agency_member(uuid) to authenticated, service_role;

alter table public.agencies enable row level security;
alter table public.agency_members enable row level security;
alter table public.agency_commissions enable row level security;

alter table public.agencies force row level security;
alter table public.agency_members force row level security;
alter table public.agency_commissions force row level security;

create policy agencies_select_member on public.agencies
  for select to authenticated
  using (public.is_agency_member(id));

create policy agency_members_select_member on public.agency_members
  for select to authenticated
  using (public.is_agency_member(agency_id));

create policy agency_commissions_select_member on public.agency_commissions
  for select to authenticated
  using (public.is_agency_member(agency_id));

revoke all on table public.agencies from public, anon, authenticated;
revoke all on table public.agency_members from public, anon, authenticated;
revoke all on table public.agency_commissions from public, anon, authenticated;

grant select on table public.agencies to authenticated;
grant select on table public.agency_members to authenticated;
grant select on table public.agency_commissions to authenticated;

grant all on table public.agencies to service_role;
grant all on table public.agency_members to service_role;
grant all on table public.agency_commissions to service_role;

create or replace function public.record_agency_commission_on_order_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  group_agency uuid;
  agency_status text;
  agency_rate integer;
begin
  if new.status = 'pagado'
     and new.amount_cop > 0
     and (tg_op = 'INSERT' or old.status is distinct from 'pagado') then
    select g.agency_id into group_agency
    from public.travel_groups g
    where g.id = new.group_id;

    if group_agency is not null then
      select a.status, a.commission_rate_bps
        into agency_status, agency_rate
      from public.agencies a
      where a.id = group_agency;

      if agency_status = 'active' then
        insert into public.agency_commissions (
          agency_id,
          order_id,
          group_id,
          order_amount_cop,
          commission_rate_bps,
          commission_cop,
          status
        )
        values (
          group_agency,
          new.id,
          new.group_id,
          new.amount_cop,
          agency_rate,
          round(new.amount_cop * agency_rate / 10000.0)::integer,
          'pending'
        )
        on conflict (order_id) do nothing;
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists record_agency_commission_on_order_paid on public.orders;
create trigger record_agency_commission_on_order_paid
after insert or update of status on public.orders
for each row execute function public.record_agency_commission_on_order_paid();

revoke all on function public.record_agency_commission_on_order_paid() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- agency_client_progress: zero-PII B2B2C funnel
-- ---------------------------------------------------------------------------

create or replace function public.agency_client_progress_rows()
returns table (
  agency_id uuid,
  group_id uuid,
  client_code text,
  people_count integer,
  stage text,
  completion_percent integer,
  ds160_paid boolean,
  radar_status text,
  attributed_at timestamptz,
  last_activity_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    tg.agency_id,
    tg.id as group_id,
    'VIS-' || upper(substr(encode(sha256(convert_to(tg.id::text, 'UTF8')), 'hex'), 1, 6)) as client_code,
    coalesce(members.people_count, 0)::integer as people_count,
    coalesce(progress.stage, 'escaner') as stage,
    coalesce(progress.completion_percent, 0)::integer as completion_percent,
    exists (
      select 1
      from public.orders o
      where o.group_id = tg.id
        and o.kind = 'ds160'
        and o.status = 'pagado'
    ) as ds160_paid,
    coalesce(radar.status, case when tg.radar_paid_at is not null then 'paused' else 'none' end) as radar_status,
    tg.attributed_at,
    coalesce(progress.last_activity_at, tg.created_at) as last_activity_at
  from public.travel_groups tg
  left join lateral (
    select count(*)::integer as people_count
    from public.group_members gm
    where gm.group_id = tg.id
  ) members on true
  left join lateral (
    select
      case
        when bool_or(a.status in ('aprobada')) then 'aprobada'
        when bool_or(a.status in ('negada_214b', 'segundo_intento')) then 'segundo_intento'
        when bool_or(a.status in ('entrevista')) then 'entrevista'
        when bool_or(a.status in ('firmado')) then 'firmado'
        when bool_and(a.status in ('pagado', 'firmado', 'entrevista', 'aprobada', 'negada_214b', 'segundo_intento')) then 'pagado'
        when bool_and(a.status in ('ds160_listo', 'pagado', 'firmado', 'entrevista', 'aprobada', 'negada_214b', 'segundo_intento')) then 'ds160_listo'
        when bool_or(a.status in ('expediente', 'ds160_listo')) then 'expediente'
        else 'escaner'
      end as stage,
      coalesce(round(avg(
        case
          when coalesce((a.ds160_progress ->> 'chapters_total')::integer, 0) <= 0 then 0
          else (
            coalesce((a.ds160_progress ->> 'chapters_done')::numeric, 0)
            / (a.ds160_progress ->> 'chapters_total')::numeric
          ) * 100
        end
      )), 0)::integer as completion_percent,
      max(a.last_activity_at) as last_activity_at
    from public.applications a
    where a.group_id = tg.id
  ) progress on true
  left join public.radar_subscriptions radar on radar.group_id = tg.id
  where tg.agency_id is not null
    and public.is_agency_member(tg.agency_id);
$$;

revoke all on function public.agency_client_progress_rows() from public, anon;
grant execute on function public.agency_client_progress_rows() to authenticated, service_role;

create view public.agency_client_progress
with (security_invoker = false, security_barrier = true)
as
select
  agency_id,
  group_id,
  client_code,
  people_count,
  stage,
  completion_percent,
  ds160_paid,
  radar_status,
  attributed_at,
  last_activity_at
from public.agency_client_progress_rows();

revoke all on table public.agency_client_progress from public, anon, authenticated;
grant select on table public.agency_client_progress to authenticated, service_role;
