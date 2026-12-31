-- List stale anonymous auth users for the scheduled cleanup job.
-- The application deletes only those with no consent, no traveler data, and no orders.
-- Do not apply this migration from the pull request.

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
  order by u.created_at asc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

revoke all on function public.list_stale_anonymous_user_ids(timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.list_stale_anonymous_user_ids(timestamptz, integer)
  to service_role;
