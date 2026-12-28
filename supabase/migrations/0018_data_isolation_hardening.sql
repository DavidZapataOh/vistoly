-- Clear the SECURITY DEFINER view advisor without changing access filters.
-- Additive only. Do not edit migrations 0001 through 0017.
--
-- group_progress, group_member_progress, and agency_client_progress already
-- read from functions that filter by auth.uid(), is_group_participant, or
-- is_agency_member. anon has no SELECT on these views. Switching the views to
-- security_invoker makes the querying role execute those same functions.
-- authenticated keeps SELECT on the views and EXECUTE on the backing functions.

alter view public.group_progress set (security_invoker = true);
alter view public.group_member_progress set (security_invoker = true);
alter view public.agency_client_progress set (security_invoker = true);
