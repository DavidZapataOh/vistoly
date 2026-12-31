-- List stale anonymous auth users that have no protected account data.
-- The application re-checks the same relations and skips on any query error.
-- Do not apply this migration from the pull request.

create or replace function public.anonymous_user_has_protected_data(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, storage
as $$
  select
    exists (select 1 from public.consent_logs c where c.subject_id = p_user_id)
    or exists (select 1 from public.travelers t where t.owner_id = p_user_id)
    or exists (select 1 from public.travel_groups g where g.owner_id = p_user_id)
    or exists (
      select 1
      from public.orders o
      join public.travel_groups g on g.id = o.group_id
      where g.owner_id = p_user_id
    )
    or exists (
      select 1
      from public.group_members gm
      join public.travelers t on t.id = gm.traveler_id
      where t.owner_id = p_user_id
    )
    or exists (select 1 from public.radar_subscriptions r where r.owner_id = p_user_id)
    or exists (
      select 1
      from public.applications a
      join public.travelers t on t.id = a.traveler_id
      where t.owner_id = p_user_id
    )
    or exists (
      select 1
      from public.applications a
      join public.travel_groups g on g.id = a.group_id
      where g.owner_id = p_user_id
    )
    or exists (
      select 1
      from public.vault_documents d
      join public.travelers t on t.id = d.traveler_id
      where t.owner_id = p_user_id
    )
    or exists (select 1 from public.message_log m where m.user_id = p_user_id)
    or exists (
      select 1
      from public.group_invites i
      where i.invited_by = p_user_id or i.accepted_by = p_user_id
    )
    or exists (select 1 from public.agency_members am where am.user_id = p_user_id)
    or exists (
      select 1
      from public.profiles p
      where p.id = p_user_id
        and (p.email is not null or p.phone_enc is not null or p.phone_hash is not null)
    )
    or exists (
      select 1
      from storage.objects so
      where so.owner = p_user_id
         or so.owner_id = p_user_id::text
    );
$$;

revoke all on function public.anonymous_user_has_protected_data(uuid)
  from public, anon, authenticated;
grant execute on function public.anonymous_user_has_protected_data(uuid)
  to service_role;

create or replace function public.list_stale_anonymous_user_ids(
  p_before timestamptz,
  p_limit integer default 50
)
returns table (id uuid)
language sql
security definer
set search_path = public, auth
as $$
  select u.id
  from auth.users u
  where u.is_anonymous is true
    and u.created_at < p_before
    and u.deleted_at is null
    and not public.anonymous_user_has_protected_data(u.id)
  order by u.created_at asc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

revoke all on function public.list_stale_anonymous_user_ids(timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.list_stale_anonymous_user_ids(timestamptz, integer)
  to service_role;
