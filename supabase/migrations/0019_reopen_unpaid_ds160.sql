-- Reopen an unpaid, ungenerated DS-160 when answers are no longer ready.
-- Additive only. Do not edit migrations 0001 through 0018.
-- Apply this file after 0018_data_isolation_hardening.sql.
--
-- Safe and idempotent:
--   * expediente stays expediente
--   * ds160_listo returns to expediente only when the group has no paid DS-160
--     order and this application has no final PDF
--   * pagado, firmado, and later states are left unchanged
--   * each real reopen writes event_logs.ds160_reopened without answer values

create or replace function public.reopen_unpaid_ds160(p_application_id uuid)
returns public.applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_row public.applications%rowtype;
  paid_order boolean := false;
  pdf_generated boolean := false;
begin
  select * into current_row
  from public.applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'application not found'
      using errcode = 'no_data_found';
  end if;

  if current_row.status is distinct from 'ds160_listo' then
    return current_row;
  end if;

  select exists (
    select 1
    from public.orders
    where group_id = current_row.group_id
      and kind = 'ds160'
      and status = 'pagado'
  ) into paid_order;

  pdf_generated :=
    coalesce(current_row.ds160_progress ->> 'ds160_final_generated_at', '') <> ''
    or exists (
      select 1
      from public.event_logs
      where application_id = current_row.id
        and type = 'ds160_final_generated'
    );

  if paid_order or pdf_generated then
    return current_row;
  end if;

  update public.applications
  set
    status = 'expediente',
    status_changed_at = now(),
    last_activity_at = now()
  where id = p_application_id
  returning * into current_row;

  insert into public.event_logs (application_id, type, payload_min)
  values (
    current_row.id,
    'ds160_reopened',
    jsonb_build_object(
      'from', 'ds160_listo',
      'to', 'expediente',
      'reason', 'answers_not_ready'
    )
  );

  return current_row;
end;
$$;

revoke all on function public.reopen_unpaid_ds160(uuid)
  from public, anon, authenticated;
grant execute on function public.reopen_unpaid_ds160(uuid)
  to service_role;
