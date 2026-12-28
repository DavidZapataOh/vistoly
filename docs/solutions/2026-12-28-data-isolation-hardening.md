# Data isolation hardening

Production inspection of project `tgwmeahbpewxkuebdquf` found no active cross-user leak. The progress views `group_progress`, `group_member_progress`, and `agency_client_progress` read from functions that filter by `auth.uid()`, `is_group_participant`, or `is_agency_member`. The `anon` role has no access to those views.

Migration `0018_data_isolation_hardening.sql` only switches those three views to `security_invoker = true`. It does not change the filter predicates, revoke `authenticated` access required by the views, or disable anonymous sign-ins.

## Advisor items left as product behavior

- Anonymous sign-ins stay enabled because the scanner creates a guest session and stores only that guest's rows.
- Vistoly signs users in with email codes or Google, not passwords. Supabase leaked-password protection is a Pro-plan Auth setting and is not required for the current sign-in flow.
- The backing progress functions remain `SECURITY DEFINER` and executable by `authenticated`, because the invoker views must call them and the functions still apply the existing membership filters.

## Deployment order

1. Apply `supabase/migrations/0018_data_isolation_hardening.sql` to the existing Free project. Do not edit `0001` through `0017`.
2. Re-run the security advisors and confirm the three views are no longer reported as `SECURITY DEFINER`.
3. No application deploy is required for this migration.
4. Do not merge or deploy from the pull request until the owner applies the migration.
