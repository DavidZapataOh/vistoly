# Phase 3 Block 2: family invites, affiliate attribution, and agency portal

Adult companions join `/grupo` through a single-use invite at `/grupo/invitacion/[token]`. The raw token is shown once; `group_invites.token_hash` stores only SHA-256. Acceptance runs server-side, creates a traveler owned by the companion, and is capped at six members by a `FOR UPDATE` lock on `travel_groups`.

`group_member_progress` exposes role, minor flag, display label, application status, and completion percent. The group owner never reads another adult's passport, vault documents, or DS-160 answers. Minors stay on the guardian account and require `menor_representado` consent.

`/a/[codigo]` validates an active `agencies.referral_code`, sets the HMAC-signed HttpOnly `vistoly_ref` cookie for 90 days, and redirects to `/escaner`. Unknown or suspended codes redirect home without a cookie. Group creation and checkout attribute `travel_groups.agency_id` once and never overwrite it.

The `/agencia` portal onboards agencies with an RNT, shows a referral link plus SVG QR, and lists `agency_client_progress` with anonymized `VIS-` codes only. Paid attributed orders insert an idempotent `agency_commissions` row. The default commission is 20% (`2000` bps) and remains configurable per agency.

Apply `supabase/migrations/0011_family_invites_and_agencies.sql` after `0010`, then `supabase/migrations/0012_agency_default_commission_20pct.sql`. Do not edit migrations `0001` through `0011`.
