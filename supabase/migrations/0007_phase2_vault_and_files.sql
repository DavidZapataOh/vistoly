-- Phase 2 Block 1: vault documents, application workflow columns, DEK versioning,
-- guardian consent linkage, owner-scoped group progress, status transitions,
-- and the private vault storage bucket.
-- Do not edit migrations 0001 through 0006.

-- ---------------------------------------------------------------------------
-- vault_documents: server-only encrypted passport artifacts
-- ---------------------------------------------------------------------------

create table public.vault_documents (
  id uuid primary key default gen_random_uuid(),
  traveler_id uuid not null references public.travelers (id) on delete cascade,
  kind text not null check (kind in ('passport_image', 'mrz', 'passport_fields', 'ais_credential')),
  ciphertext text,
  storage_path text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index vault_documents_expires_at_idx on public.vault_documents (expires_at);
create index vault_documents_traveler_id_idx on public.vault_documents (traveler_id);

alter table public.vault_documents enable row level security;
alter table public.vault_documents force row level security;

revoke all on table public.vault_documents from public, anon, authenticated;
grant all on table public.vault_documents to service_role;

-- ---------------------------------------------------------------------------
-- applications: encrypted DS-160 payload and server-managed workflow columns
-- ---------------------------------------------------------------------------

alter table public.applications
  add column ds160_enc text,
  add column ds160_progress jsonb not null default '{}'::jsonb,
  add column status_changed_at timestamptz,
  add column interview_reported_at timestamptz,
  add column last_activity_at timestamptz not null default now();

-- Column grants from 0003 stay in force: authenticated may insert only
-- traveler_id, group_id, schema_id, schema_version, answers_enc, axis_words
-- and may update only answers_enc and axis_words. New sensitive columns
-- remain server-managed.
revoke insert, update on table public.applications from anon, authenticated;

grant insert (
  traveler_id,
  group_id,
  schema_id,
  schema_version,
  answers_enc,
  axis_words
) on table public.applications to authenticated;

grant update (
  answers_enc,
  axis_words
) on table public.applications to authenticated;

-- ---------------------------------------------------------------------------
-- travelers: DEK version and cryptographic-erasure marker
-- ---------------------------------------------------------------------------

alter table public.travelers
  add column dek_version integer not null default 1,
  add column deleted_at timestamptz;

revoke insert, update on table public.travelers from anon, authenticated;

grant insert (
  id,
  owner_id,
  country_origin,
  keep_vault
) on table public.travelers to authenticated;

grant update (
  country_origin,
  keep_vault
) on table public.travelers to authenticated;

-- ---------------------------------------------------------------------------
-- consent_logs: optional traveler link for guardian representation.
-- traveler_id is intentionally not a foreign key: consent_logs rejects UPDATE,
-- so ON DELETE SET NULL would block Ley 1581 traveler/account deletion.
-- Existing hash-chain payload is unchanged so historical rows stay verifiable.
-- ---------------------------------------------------------------------------

alter table public.consent_logs
  add column traveler_id uuid;

create index consent_logs_traveler_id_idx on public.consent_logs (traveler_id);

-- ---------------------------------------------------------------------------
-- group_progress: owner sees status and chapter counts, never answers or PII
-- ---------------------------------------------------------------------------

create or replace function public.group_progress_rows()
returns table (
  group_id uuid,
  traveler_id uuid,
  role text,
  is_minor boolean,
  status text,
  chapters_done integer,
  chapters_total integer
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
    latest.status,
    coalesce((latest.ds160_progress ->> 'chapters_done')::integer, 0) as chapters_done,
    coalesce((latest.ds160_progress ->> 'chapters_total')::integer, 0) as chapters_total
  from public.group_members gm
  join public.travel_groups g on g.id = gm.group_id
  left join lateral (
    select a.status, a.ds160_progress
    from public.applications a
    where a.group_id = gm.group_id
      and a.traveler_id = gm.traveler_id
    order by a.created_at desc, a.id desc
    limit 1
  ) latest on true
  where g.owner_id = (select auth.uid());
$$;

revoke all on function public.group_progress_rows() from public, anon;
grant execute on function public.group_progress_rows() to authenticated, service_role;

create view public.group_progress
with (security_invoker = false, security_barrier = true)
as
select
  group_id,
  traveler_id,
  role,
  is_minor,
  status,
  chapters_done,
  chapters_total
from public.group_progress_rows();

revoke all on table public.group_progress from public, anon, authenticated;
grant select on table public.group_progress to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Atomic application status transitions (service_role only)
-- ---------------------------------------------------------------------------

create or replace function public.transition_application_status(
  p_application_id uuid,
  p_from text,
  p_to text
)
returns public.applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_row public.applications%rowtype;
  allowed boolean := false;
begin
  select * into current_row
  from public.applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'application not found'
      using errcode = 'no_data_found';
  end if;

  if current_row.status is distinct from p_from then
    raise exception 'application status does not match expected from-state'
      using errcode = 'check_violation';
  end if;

  allowed :=
    (p_from = 'escaner' and p_to in ('expediente', 'pagado'))
    or (p_from = 'expediente' and p_to in ('ds160_listo', 'pagado'))
    or (p_from = 'ds160_listo' and p_to = 'pagado')
    or (p_from = 'pagado' and p_to = 'firmado')
    or (p_from = 'firmado' and p_to = 'entrevista')
    or (p_from = 'entrevista' and p_to in ('aprobada', 'negada_214b'))
    or (p_from = 'negada_214b' and p_to = 'segundo_intento')
    or (p_from = 'segundo_intento' and p_to = 'expediente');

  if not allowed then
    raise exception 'status transition is not allowed'
      using errcode = 'check_violation';
  end if;

  update public.applications
  set
    status = p_to,
    status_changed_at = now(),
    last_activity_at = now()
  where id = p_application_id
  returning * into current_row;

  return current_row;
end;
$$;

revoke all on function public.transition_application_status(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.transition_application_status(uuid, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Private vault bucket (idempotent). No public read policies.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('vault', 'vault', false)
on conflict (id) do nothing;

update storage.buckets
set public = false
where id = 'vault';
