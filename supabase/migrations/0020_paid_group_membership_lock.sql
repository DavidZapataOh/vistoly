-- Freeze family-group membership after a paid DS-160 order.
-- Additive only. Do not edit migrations 0001 through 0019.
-- Apply this file after 0019_reopen_unpaid_ds160.sql.
--
-- A paid DS-160 order is priced for the people who were in the group at
-- checkout. Adding a companion or minor afterwards would unlock another
-- traveler without a matching charge. Removing a member after payment would
-- change the paid party. The titular row inserted at group creation stays
-- allowed because no paid order exists yet. Membership deletes are allowed
-- only after the traveler row has been crypto-shredded for account deletion.

create or replace function public.enforce_paid_group_membership_lock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  target_group uuid;
  paid boolean := false;
begin
  target_group := coalesce(new.group_id, old.group_id);

  perform 1
  from public.travel_groups
  where id = target_group
  for update;

  select exists (
    select 1
    from public.orders
    where group_id = target_group
      and kind = 'ds160'
      and status = 'pagado'
  ) into paid;

  if paid then
    -- Account deletion crypto-shreds the traveler first, then drops membership.
    -- That cleanup must still succeed after payment. Live add/remove stays blocked.
    if tg_op = 'DELETE' and exists (
      select 1
      from public.travelers
      where id = old.traveler_id
        and deleted_at is not null
    ) then
      return old;
    end if;
    raise exception 'paid group membership is locked'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_paid_group_membership_lock on public.group_members;
create trigger enforce_paid_group_membership_lock
before insert or delete on public.group_members
for each row execute function public.enforce_paid_group_membership_lock();

revoke all on function public.enforce_paid_group_membership_lock() from public, anon, authenticated;
