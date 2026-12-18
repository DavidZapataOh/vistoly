-- Endurecimiento posterior a 0001/0002, ya aplicadas en el proyecto remoto.
-- No reescribe esas migraciones.

-- ---------------------------------------------------------------------------
-- applications: el cliente no escribe columnas de cobro ni de estado
-- ---------------------------------------------------------------------------

revoke insert, update on table public.applications from authenticated;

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

create or replace function public.enforce_second_attempt_previous()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  previous public.applications%rowtype;
begin
  if new.is_second_attempt then
    if new.previous_application_id is null then
      raise exception 'un segundo intento requiere la solicitud anterior'
        using errcode = 'check_violation';
    end if;

    if new.previous_application_id = new.id then
      raise exception 'la solicitud anterior debe ser otra fila'
        using errcode = 'check_violation';
    end if;

    select * into previous
    from public.applications
    where id = new.previous_application_id;

    if not found then
      raise exception 'la solicitud anterior no existe'
        using errcode = 'foreign_key_violation';
    end if;

    if previous.traveler_id <> new.traveler_id then
      raise exception 'la solicitud anterior debe ser del mismo viajero'
        using errcode = 'check_violation';
    end if;

    if previous.status <> 'negada_214b' then
      raise exception 'la solicitud anterior debe estar negada por 214(b)'
        using errcode = 'check_violation';
    end if;

    if previous.created_at > new.created_at then
      raise exception 'la solicitud anterior debe ser anterior'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists applications_second_attempt_previous on public.applications;
create trigger applications_second_attempt_previous
before insert or update on public.applications
for each row execute function public.enforce_second_attempt_previous();

revoke all on function public.enforce_second_attempt_previous() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- consent_logs: inserción solo con service role y cadena de hashes en servidor
-- ---------------------------------------------------------------------------

revoke insert on table public.consent_logs from authenticated;
drop policy if exists consent_logs_insert_own on public.consent_logs;

alter table public.consent_logs alter column prev_hash drop not null;

create or replace function public.enforce_consent_logs_chain()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  latest_hash text;
begin
  perform pg_advisory_xact_lock(hashtext(new.subject_id::text));

  new.created_at := now();

  select c.hash into latest_hash
  from public.consent_logs c
  where c.subject_id = new.subject_id
  order by c.created_at desc, c.id desc
  limit 1;

  new.prev_hash := latest_hash;
  return new;
end;
$$;

drop trigger if exists consent_logs_chain on public.consent_logs;
create trigger consent_logs_chain
before insert on public.consent_logs
for each row execute function public.enforce_consent_logs_chain();

revoke all on function public.enforce_consent_logs_chain() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- coherence_flags: la cita de IA no puede ser solo espacios
-- ---------------------------------------------------------------------------

alter table public.coherence_flags drop constraint if exists coherence_flags_ia_citation;
alter table public.coherence_flags
  add constraint coherence_flags_ia_citation
  check (source <> 'ia' or (citation is not null and btrim(citation) <> ''));
