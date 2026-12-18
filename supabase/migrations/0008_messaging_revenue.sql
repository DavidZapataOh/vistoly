-- Phase 2 Block 5: Ley 2300 message log, service-fee revenue ledger,
-- yearly UVT summary, and clean interview-outcome transitions.
-- Do not edit migrations 0001 through 0007.
-- applications.is_second_attempt, previous_application_id, and
-- interview_reported_at already exist in 0001/0007.

-- ---------------------------------------------------------------------------
-- message_log: server-only outbound contact history for Ley 2300 limits
-- ---------------------------------------------------------------------------

create table public.message_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  channel text not null check (channel in ('email', 'whatsapp', 'sms')),
  category text not null check (category in ('transactional', 'marketing')),
  template_key text not null,
  status text not null check (status in ('queued', 'sent', 'skipped', 'failed', 'unsubscribed')),
  scheduled_for timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index message_log_user_created_idx
  on public.message_log (user_id, created_at desc);
create index message_log_user_category_sent_idx
  on public.message_log (user_id, category, sent_at desc);

alter table public.message_log enable row level security;
alter table public.message_log force row level security;

revoke all on table public.message_log from public, anon, authenticated;
grant all on table public.message_log to service_role;

-- ---------------------------------------------------------------------------
-- revenue_ledger: Vistoly service fee only (never the consular fee)
-- ---------------------------------------------------------------------------

create table public.revenue_ledger (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete restrict,
  amount_cop integer not null check (amount_cop >= 0),
  recorded_at timestamptz not null default now(),
  fiscal_year integer not null
);

create index revenue_ledger_fiscal_year_idx on public.revenue_ledger (fiscal_year);

alter table public.revenue_ledger enable row level security;
alter table public.revenue_ledger force row level security;

revoke all on table public.revenue_ledger from public, anon, authenticated;
grant all on table public.revenue_ledger to service_role;

create or replace function public.record_revenue_ledger_on_order_paid()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  bogota_year integer;
begin
  if new.status = 'pagado' and (tg_op = 'INSERT' or old.status is distinct from 'pagado') then
    bogota_year := extract(year from (coalesce(new.created_at, now()) at time zone 'America/Bogota'))::integer;
    insert into public.revenue_ledger (order_id, amount_cop, recorded_at, fiscal_year)
    values (new.id, new.amount_cop, now(), bogota_year)
    on conflict (order_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists record_revenue_ledger_on_order_paid on public.orders;
create trigger record_revenue_ledger_on_order_paid
after insert or update of status on public.orders
for each row execute function public.record_revenue_ledger_on_order_paid();

revoke all on function public.record_revenue_ledger_on_order_paid() from public, anon, authenticated;

-- 3,500 UVT in 2026 = COP 183,309,000. Alert at 80% = COP 146,647,200.
create or replace view public.revenue_yearly_summary
with (security_invoker = true, security_barrier = true)
as
select
  fiscal_year,
  coalesce(sum(amount_cop), 0)::integer as total_cop,
  count(*)::integer as order_count,
  183309000::integer as uvt_threshold_cop,
  round((coalesce(sum(amount_cop), 0)::numeric / 183309000::numeric) * 100, 4) as pct_of_threshold,
  coalesce(sum(amount_cop), 0) >= 146647200 as alert_80_reached
from public.revenue_ledger
group by fiscal_year;

revoke all on table public.revenue_yearly_summary from public, anon, authenticated;
grant select on table public.revenue_yearly_summary to service_role;

-- ---------------------------------------------------------------------------
-- Outcome reporting may happen from firmado or entrevista.
-- Second-attempt rows start at expediente after the denied application.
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
    or (p_from = 'firmado' and p_to in ('entrevista', 'aprobada', 'negada_214b'))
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
