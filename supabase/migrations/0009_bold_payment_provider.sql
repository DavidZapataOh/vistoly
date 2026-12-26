-- Additive Bold payment provider migration.
-- Do not edit migrations 0001 through 0008.

-- Rename provider transaction columns while preserving existing rows and uniqueness.
alter table public.payments rename column wompi_tx_id to provider_tx_id;
alter table public.payment_events rename column wompi_tx_id to provider_tx_id;

alter table public.payments
  add column if not exists provider text not null default 'wompi'
  check (provider in ('wompi', 'bold'));

alter table public.orders
  add column if not exists provider text not null default 'wompi'
  check (provider in ('wompi', 'bold'));

alter table public.orders
  add column if not exists payment_link text;

create unique index if not exists orders_payment_link_uidx
  on public.orders (payment_link)
  where payment_link is not null;

alter table public.payments alter column provider set default 'bold';
alter table public.orders alter column provider set default 'bold';

drop function if exists public.mark_order_paid(uuid, text, integer, text);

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
begin
  select status into current_status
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

  update public.applications
  set status = 'pagado'
  where group_id = (select group_id from public.orders where id = p_order_id)
    and status in ('escaner', 'expediente', 'ds160_listo');

  return 'paid';
end;
$$;

create or replace function public.mark_order_failed(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.orders
  set status = 'fallido'
  where id = p_order_id
    and status = 'pendiente';
end;
$$;

create or replace function public.mark_order_refunded(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.orders
  set status = 'reembolsado'
  where id = p_order_id
    and status in ('pagado', 'revision');

  delete from public.revenue_ledger
  where order_id = p_order_id;
end;
$$;

revoke all on function public.mark_order_paid(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.mark_order_failed(uuid) from public, anon, authenticated;
revoke all on function public.mark_order_refunded(uuid) from public, anon, authenticated;
grant execute on function public.mark_order_paid(uuid, text, integer, text) to service_role;
grant execute on function public.mark_order_failed(uuid) to service_role;
grant execute on function public.mark_order_refunded(uuid) to service_role;

-- Unique constraint followed the renamed column; keep RLS unchanged.
comment on column public.payments.provider_tx_id is 'Provider transaction or payment identifier';
comment on column public.orders.payment_link is 'Bold payment link identifier (LNK_*)';
