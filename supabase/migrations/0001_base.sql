-- Vistoly · Fase 1 · esquema base, constraints, índices y RLS.
-- Tablas: profiles, travel_groups, group_members, travelers, visa_schemas,
-- applications, coherence_flags, orders, payments, payment_events, consent_logs, event_logs.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  phone_enc text,
  created_at timestamptz not null default now()
);

create table public.travel_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  agency_id uuid,
  radar_paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.travelers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  country_origin text not null default 'CO',
  dek_wrapped text,
  dek_provider text not null default 'env' check (dek_provider in ('env', 'kms')),
  keep_vault boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.travel_groups (id) on delete cascade,
  traveler_id uuid not null references public.travelers (id) on delete cascade,
  role text not null check (role in ('titular', 'acompanante')),
  is_minor boolean not null default false,
  guardian_traveler_id uuid references public.travelers (id),
  created_at timestamptz not null default now(),
  primary key (group_id, traveler_id),
  constraint group_members_minor_guardian check (
    (is_minor = false) or (guardian_traveler_id is not null)
  )
);

create table public.visa_schemas (
  id text not null,
  version text not null,
  destination text not null,
  origin_packs text[] not null default '{}',
  cards_json jsonb not null,
  rules_json jsonb not null,
  created_at timestamptz not null default now(),
  primary key (id, version)
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  traveler_id uuid not null references public.travelers (id) on delete cascade,
  group_id uuid not null references public.travel_groups (id) on delete cascade,
  schema_id text not null,
  schema_version text not null,
  answers_enc text,
  axis_words jsonb,
  status text not null default 'escaner' check (
    status in (
      'escaner',
      'expediente',
      'ds160_listo',
      'pagado',
      'firmado',
      'entrevista',
      'aprobada',
      'negada_214b',
      'segundo_intento'
    )
  ),
  ceac_app_id_enc text,
  previous_application_id uuid references public.applications (id),
  is_second_attempt boolean not null default false,
  created_at timestamptz not null default now(),
  constraint applications_schema_fk
    foreign key (schema_id, schema_version)
    references public.visa_schemas (id, version),
  constraint applications_second_attempt_prev check (
    (is_second_attempt = false) or (previous_application_id is not null)
  )
);

create table public.coherence_flags (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  rule_id text,
  source text not null check (source in ('regla', 'ia')),
  severity text not null check (severity in ('roja', 'ambar')),
  axis text not null check (axis in ('arraigo', 'finanzas', 'coherencia', 'plan_viaje')),
  citation text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint coherence_flags_ia_citation check (source <> 'ia' or citation is not null)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.travel_groups (id) on delete cascade,
  kind text not null check (kind in ('ds160', 'radar')),
  amount_cop integer not null check (amount_cop >= 0),
  people_count integer not null check (people_count between 1 and 6),
  reference text not null unique,
  status text not null default 'pendiente' check (
    status in ('pendiente', 'pagado', 'fallido', 'reembolsado', 'revision')
  ),
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  wompi_tx_id text not null,
  status text not null,
  amount_in_cents integer not null check (amount_in_cents >= 0),
  raw_event_id text,
  created_at timestamptz not null default now(),
  constraint payments_tx_status_unique unique (wompi_tx_id, status)
);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  wompi_tx_id text not null,
  status text not null,
  checksum text not null,
  received_at timestamptz not null default now(),
  constraint payment_events_idempotent unique (wompi_tx_id, status, checksum)
);

create table public.consent_logs (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.profiles (id) on delete restrict,
  purpose text not null check (
    purpose in (
      'datos_personales',
      'datos_sensibles',
      'marketing',
      'radar_mandato',
      'menor_representado'
    )
  ),
  channel text not null check (channel in ('web', 'whatsapp', 'correo')),
  text_version text not null,
  granted boolean not null,
  ip_hash text,
  created_at timestamptz not null default now(),
  prev_hash text not null,
  hash text not null
);

create table public.event_logs (
  id uuid primary key default gen_random_uuid(),
  application_id uuid references public.applications (id) on delete set null,
  type text not null,
  payload_min jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Índices
-- ---------------------------------------------------------------------------

create index travel_groups_owner_id_idx on public.travel_groups (owner_id);
create index travelers_owner_id_idx on public.travelers (owner_id);
create index group_members_traveler_id_idx on public.group_members (traveler_id);
create index group_members_guardian_idx on public.group_members (guardian_traveler_id);
create unique index group_members_one_titular_idx
  on public.group_members (group_id)
  where role = 'titular';
create index applications_group_id_idx on public.applications (group_id);
create index applications_status_idx on public.applications (status);
create index applications_traveler_id_idx on public.applications (traveler_id);
create unique index applications_second_attempt_prev_idx
  on public.applications (previous_application_id)
  where is_second_attempt = true and previous_application_id is not null;
create index coherence_flags_application_id_idx on public.coherence_flags (application_id);
create index orders_group_id_idx on public.orders (group_id);
create unique index orders_one_radar_paid_per_group_idx
  on public.orders (group_id)
  where kind = 'radar' and status = 'pagado';
create index payments_order_id_idx on public.payments (order_id);
create index consent_logs_subject_id_idx on public.consent_logs (subject_id, created_at);
create index event_logs_application_id_idx on public.event_logs (application_id);

-- ---------------------------------------------------------------------------
-- Triggers de integridad
-- ---------------------------------------------------------------------------

create or replace function public.enforce_group_member_limit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  member_count integer;
begin
  select count(*) into member_count
  from public.group_members
  where group_id = new.group_id;

  if member_count >= 6 then
    raise exception 'un grupo admite máximo 6 miembros'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger group_members_limit
before insert on public.group_members
for each row execute function public.enforce_group_member_limit();

create or replace function public.reject_consent_logs_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'consent_logs es de solo inserción'
    using errcode = 'integrity_constraint_violation';
end;
$$;

create trigger consent_logs_no_update
before update on public.consent_logs
for each row execute function public.reject_consent_logs_mutation();

create trigger consent_logs_no_delete
before delete on public.consent_logs
for each row execute function public.reject_consent_logs_mutation();

-- ---------------------------------------------------------------------------
-- Helpers de pertenencia (security invoker + RLS)
-- ---------------------------------------------------------------------------

create or replace function public.is_group_owner(p_group_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1
    from public.travel_groups g
    where g.id = p_group_id
      and g.owner_id = (select auth.uid())
  );
$$;

create or replace function public.owns_traveler(p_traveler_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1
    from public.travelers t
    where t.id = p_traveler_id
      and t.owner_id = (select auth.uid())
  );
$$;

create or replace function public.owns_application(p_application_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1
    from public.applications a
    join public.travelers t on t.id = a.traveler_id
    where a.id = p_application_id
      and t.owner_id = (select auth.uid())
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.travel_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.travelers enable row level security;
alter table public.visa_schemas enable row level security;
alter table public.applications enable row level security;
alter table public.coherence_flags enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.consent_logs enable row level security;
alter table public.event_logs enable row level security;

alter table public.profiles force row level security;
alter table public.travel_groups force row level security;
alter table public.group_members force row level security;
alter table public.travelers force row level security;
alter table public.visa_schemas force row level security;
alter table public.applications force row level security;
alter table public.coherence_flags force row level security;
alter table public.orders force row level security;
alter table public.payments force row level security;
alter table public.payment_events force row level security;
alter table public.consent_logs force row level security;
alter table public.event_logs force row level security;

-- profiles
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- travel_groups
create policy travel_groups_select_own on public.travel_groups
  for select to authenticated
  using (owner_id = (select auth.uid()));

create policy travel_groups_insert_own on public.travel_groups
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy travel_groups_update_own on public.travel_groups
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy travel_groups_delete_own on public.travel_groups
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- travelers
create policy travelers_select_own on public.travelers
  for select to authenticated
  using (owner_id = (select auth.uid()));

create policy travelers_insert_own on public.travelers
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy travelers_update_own on public.travelers
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy travelers_delete_own on public.travelers
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- group_members: el titular del grupo o el dueño del viajero
create policy group_members_select_own on public.group_members
  for select to authenticated
  using (
    public.is_group_owner(group_id)
    or public.owns_traveler(traveler_id)
  );

create policy group_members_insert_own on public.group_members
  for insert to authenticated
  with check (
    public.is_group_owner(group_id)
    and public.owns_traveler(traveler_id)
  );

create policy group_members_update_own on public.group_members
  for update to authenticated
  using (public.is_group_owner(group_id))
  with check (
    public.is_group_owner(group_id)
    and public.owns_traveler(traveler_id)
  );

create policy group_members_delete_own on public.group_members
  for delete to authenticated
  using (public.is_group_owner(group_id));

-- visa_schemas: catálogo de solo lectura para sesiones con uid
create policy visa_schemas_select_authenticated on public.visa_schemas
  for select to authenticated
  using ((select auth.uid()) is not null);

-- applications: solo viajeros que posee el titular (incluye menores)
create policy applications_select_own on public.applications
  for select to authenticated
  using (public.owns_traveler(traveler_id) and public.is_group_owner(group_id));

create policy applications_insert_own on public.applications
  for insert to authenticated
  with check (public.owns_traveler(traveler_id) and public.is_group_owner(group_id));

create policy applications_update_own on public.applications
  for update to authenticated
  using (public.owns_traveler(traveler_id))
  with check (public.owns_traveler(traveler_id) and public.is_group_owner(group_id));

create policy applications_delete_own on public.applications
  for delete to authenticated
  using (public.owns_traveler(traveler_id));

-- coherence_flags
create policy coherence_flags_select_own on public.coherence_flags
  for select to authenticated
  using (public.owns_application(application_id));

create policy coherence_flags_insert_own on public.coherence_flags
  for insert to authenticated
  with check (public.owns_application(application_id));

create policy coherence_flags_update_own on public.coherence_flags
  for update to authenticated
  using (public.owns_application(application_id))
  with check (public.owns_application(application_id));

create policy coherence_flags_delete_own on public.coherence_flags
  for delete to authenticated
  using (public.owns_application(application_id));

-- orders y payments: el titular lee; la escritura queda en el servidor
create policy orders_select_own on public.orders
  for select to authenticated
  using (public.is_group_owner(group_id));

create policy payments_select_own on public.payments
  for select to authenticated
  using (
    exists (
      select 1
      from public.orders o
      where o.id = payments.order_id
        and public.is_group_owner(o.group_id)
    )
  );

-- payment_events: sin acceso de cliente
-- (RLS activa y ninguna política para authenticated/anon)

-- consent_logs: lectura e inserción propias; UPDATE/DELETE bloqueados
create policy consent_logs_select_own on public.consent_logs
  for select to authenticated
  using (subject_id = (select auth.uid()));

create policy consent_logs_insert_own on public.consent_logs
  for insert to authenticated
  with check (subject_id = (select auth.uid()));

-- event_logs: lectura de las aplicaciones propias; inserción desde servidor
create policy event_logs_select_own on public.event_logs
  for select to authenticated
  using (
    application_id is not null
    and public.owns_application(application_id)
  );

-- ---------------------------------------------------------------------------
-- Grants explícitos (Data API ya no expone tablas nuevas por defecto)
-- ---------------------------------------------------------------------------

revoke all on table public.profiles from anon, authenticated, public;
revoke all on table public.travel_groups from anon, authenticated, public;
revoke all on table public.group_members from anon, authenticated, public;
revoke all on table public.travelers from anon, authenticated, public;
revoke all on table public.visa_schemas from anon, authenticated, public;
revoke all on table public.applications from anon, authenticated, public;
revoke all on table public.coherence_flags from anon, authenticated, public;
revoke all on table public.orders from anon, authenticated, public;
revoke all on table public.payments from anon, authenticated, public;
revoke all on table public.payment_events from anon, authenticated, public;
revoke all on table public.consent_logs from anon, authenticated, public;
revoke all on table public.event_logs from anon, authenticated, public;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.travel_groups to authenticated;
grant select, insert, update, delete on table public.group_members to authenticated;
grant select, insert, update, delete on table public.travelers to authenticated;
grant select on table public.visa_schemas to authenticated;
grant select, insert, update, delete on table public.applications to authenticated;
grant select, insert, update, delete on table public.coherence_flags to authenticated;
grant select on table public.orders to authenticated;
grant select on table public.payments to authenticated;
grant select, insert on table public.consent_logs to authenticated;
grant select on table public.event_logs to authenticated;

grant all on table public.profiles to service_role;
grant all on table public.travel_groups to service_role;
grant all on table public.group_members to service_role;
grant all on table public.travelers to service_role;
grant all on table public.visa_schemas to service_role;
grant all on table public.applications to service_role;
grant all on table public.coherence_flags to service_role;
grant all on table public.orders to service_role;
grant all on table public.payments to service_role;
grant all on table public.payment_events to service_role;
grant select, insert on table public.consent_logs to service_role;
grant all on table public.event_logs to service_role;

revoke all on function public.enforce_group_member_limit() from public, anon, authenticated;
revoke all on function public.reject_consent_logs_mutation() from public, anon, authenticated;
grant execute on function public.is_group_owner(uuid) to authenticated, service_role;
grant execute on function public.owns_traveler(uuid) to authenticated, service_role;
grant execute on function public.owns_application(uuid) to authenticated, service_role;
