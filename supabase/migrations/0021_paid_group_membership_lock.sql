-- Freeze family-group membership after a paid DS-160 order.
-- Additive only. Do not edit migrations 0001 through 0020.
-- Apply this file after 0020_anonymous_user_cleanup.sql.
-- Do not apply this migration from the pull request.
--
-- A paid DS-160 order is priced for the people who were in the group at
-- checkout. Adding a companion or minor afterwards would unlock another
-- traveler without a matching charge. Removing a member, or moving a
-- membership to another group or traveler, would change the paid party.
-- The titular row inserted at group creation stays allowed because no paid
-- order exists yet. Membership deletes are allowed only after the traveler
-- row has been crypto-shredded for account deletion. A paid travel group
-- cannot be deleted while any of its travelers is still active.

create or replace function public.group_has_paid_ds160(p_group_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.orders
    where group_id = p_group_id
      and kind = 'ds160'
      and status = 'pagado'
  );
$$;

create or replace function public.enforce_paid_group_membership_lock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  old_paid boolean := false;
  new_paid boolean := false;
begin
  if tg_op = 'INSERT' then
    perform 1 from public.travel_groups where id = new.group_id for update;
    if public.group_has_paid_ds160(new.group_id) then
      raise exception 'paid group membership is locked'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    perform 1 from public.travel_groups where id = old.group_id for update;
    if public.group_has_paid_ds160(old.group_id) then
      -- Account deletion crypto-shreds the traveler first, then drops membership.
      if exists (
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
    return old;
  end if;

  -- UPDATE: block moving the membership to another group or traveler when
  -- either the old or the new group already has a paid DS-160 order.
  if new.group_id is distinct from old.group_id
     or new.traveler_id is distinct from old.traveler_id then
    perform 1 from public.travel_groups where id = old.group_id for update;
    if new.group_id is distinct from old.group_id then
      perform 1 from public.travel_groups where id = new.group_id for update;
    end if;
    old_paid := public.group_has_paid_ds160(old.group_id);
    new_paid := public.group_has_paid_ds160(new.group_id);
    if old_paid or new_paid then
      raise exception 'paid group membership is locked'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_paid_group_membership_lock on public.group_members;
create trigger enforce_paid_group_membership_lock
before insert or update or delete on public.group_members
for each row execute function public.enforce_paid_group_membership_lock();

create or replace function public.enforce_paid_travel_group_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.group_has_paid_ds160(old.id) and exists (
    select 1
    from public.group_members gm
    join public.travelers t on t.id = gm.traveler_id
    where gm.group_id = old.id
      and t.deleted_at is null
  ) then
    raise exception 'paid travel group cannot be deleted while travelers remain'
      using errcode = 'check_violation';
  end if;
  return old;
end;
$$;

drop trigger if exists enforce_paid_travel_group_delete on public.travel_groups;
create trigger enforce_paid_travel_group_delete
before delete on public.travel_groups
for each row execute function public.enforce_paid_travel_group_delete();

revoke all on function public.group_has_paid_ds160(uuid) from public, anon, authenticated;
revoke all on function public.enforce_paid_group_membership_lock() from public, anon, authenticated;
revoke all on function public.enforce_paid_travel_group_delete() from public, anon, authenticated;
