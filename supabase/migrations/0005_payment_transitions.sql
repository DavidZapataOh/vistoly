-- Atomic order transitions for Wompi webhooks and reconciliation.
-- The webhook never updates payment state with loose writes.

create or replace function public.mark_order_paid(
  p_order_id uuid,
  p_wompi_tx_id text,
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

  if current_status <> 'pendiente' then
    return current_status;
  end if;

  update public.orders
  set status = 'pagado'
  where id = p_order_id
    and status = 'pendiente';

  insert into public.payments (order_id, wompi_tx_id, status, amount_in_cents, raw_event_id)
  values (p_order_id, p_wompi_tx_id, 'APPROVED', p_amount_in_cents, p_raw_event_id)
  on conflict (wompi_tx_id, status) do nothing;

  update public.applications
  set status = 'pagado'
  where group_id = (select group_id from public.orders where id = p_order_id)
    and status in ('escaner', 'expediente', 'ds160_listo');

  return 'paid';
end;
$$;

create or replace function public.mark_order_review(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.orders
  set status = 'revision'
  where id = p_order_id
    and status = 'pendiente';
end;
$$;

revoke all on function public.mark_order_paid(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.mark_order_review(uuid) from public, anon, authenticated;
grant execute on function public.mark_order_paid(uuid, text, integer, text) to service_role;
grant execute on function public.mark_order_review(uuid) to service_role;
