# Phase 1 security and architecture learnings

Phase 1 established invariants that later phases must keep. The code and tests show the current behavior; this note records why those shapes exist, so a later change does not quietly undo them.

## Column-level grants on `applications`

Row-level policies are not enough. A policy that allows a traveler to update their own row still lets that update touch every column the role can write. `0003_security_hardening.sql` therefore revokes table-wide `INSERT`/`UPDATE` from `authenticated` and grants only `traveler_id`, `group_id`, `schema_id`, `schema_version`, `answers_enc`, and `axis_words` on insert, and only `answers_enc` and `axis_words` on update. Status, payment, and second-attempt columns stay server-owned. Do not "simplify" this back to a table grant. New columns that affect money or workflow need an explicit grant decision in a new migration. Do not edit `0001`–`0003`; they are already applied.

## Profile row before foreign keys

`travel_groups` and `travelers` reference `public.profiles`. Anonymous and magic-link users are created in `auth.users` before any app code runs, so the profile cannot be inserted only from a page. `0004_profiles_trigger.sql` adds `handle_new_user()` as `AFTER INSERT ON auth.users`, `SECURITY DEFINER`, `SET search_path = public`. The narrow search path is required so the definer function cannot be tricked into another schema. Because of that search path, `digest()` is not visible: pgcrypto is installed in `extensions`, and the consent trigger must call `extensions.digest`.

## Consent hash chain is server-only

`consent_logs` is append-only. Clients do not insert. `POST /api/consent` checks the session, then writes with the service role. The `BEFORE INSERT` trigger takes an advisory lock per subject, sets `prev_hash` from the latest row, and writes the SHA-256 of the canonical payload. A client-supplied hash or `prev_hash` cannot be trusted; concurrent inserts would otherwise fork the chain. Accepting `datos_personales` never writes `datos_sensibles`. Those purposes stay separate records.

Without a current personal-data grant, scanner answers stay in `localStorage` (`vistoly.scan.v1`). `POST /api/scan/answers` returns `{ persisted: false, reason: "consent_required" }` and does not write `answers_enc`. Opening `/escaner` must not ask for personal data first.

## Thermometer words only

Axis scores exist only inside `lib/visa-engine/thermometer.ts`. The public result is `Sólido`, `Mejorable`, or `Revisar`. Any open red flag forces `Revisar` on that axis. Serialized engine output must not contain `%` or `aprobación`. The result page and the scanner repeat that rule in the UI: no percentages, no approval promise, and none of the banned demo phrases (`1 toque`, `Toca una respuesta`, `Demostración`, `Ejemplo ilustrativo`).

## Bold: verify, then idempotent transition

The browser never chooses the amount. `POST /api/checkout` prices the order on the server and creates a Bold payment link with whole COP pesos. The webhook verifies `x-bold-signature` over the Base64-encoded raw body and writes nothing on a bad signature. A valid event is inserted into `payment_events` first; a duplicate key returns 200 and does not emit another `payment_succeeded`. If the event amount does not match the order COP total, the order is flagged for review and is not unlocked. Only `SALE_APPROVED` plus a matching amount moves the order to `pagado`, and the PostHog event is recorded once. Pending links are reconciled by `/api/cron/reconcile-payments` on the Vercel schedule `*/15 * * * *`, including Bold sandbox when `BOLD_IDENTITY_KEY` is set. Missing keys fail closed on every deployed environment. Local simulation without `BOLD_IDENTITY_KEY` is allowed only off Vercel in test or with `BOLD_ALLOW_LOCAL_SIMULATION=true`; it must not invent a paid order on checkout create. `SALE_REJECTED` leaves the order `pendiente` so the same Bold link can be retried.

## Analytics

PostHog traffic goes through `/ingest` on this origin. Feature flags are bootstrapped in `proxy.ts` and written to a cookie before the first render, so the checkout flag does not flicker. Session recording masks inputs. Property scrubbing drops answer payloads, passport fields, and other personal details before any capture. Do not put scanner answers on an analytics event to "make the funnel easier to debug."

## What is still outside the repo

Anonymous sign-in is implemented in the app, but the remote Supabase project can still have the anonymous provider disabled. Until that dashboard setting is on, `/escaner` runs from local progress only and account linking cannot create the anonymous user. Bold and PostHog secrets are environment configuration, not committed values. Production charges stay blocked until the Phase 2 gate: real DS-160, legal copy review, and Bold production approval.
