# Vistoly edge-case matrix

Date: 2026-12-31. Scope: every page, API, webhook, cron, RPC, RLS surface, state machine, template, and env-dependent branch on `main` at `3fafa80`, plus the focused fix PRs opened from this audit.

Status values: `pass` (behavior already held on main), `fixed` (failed on main, covered by a new test and a fix PR), `fail` (still broken on main and not fixed here), `needs-owner` (business or legal decision), `needs-owner-coordination` (UI owned by another open PR).

This matrix is the coverage contract. A row is not closed by a unit mock of an internal helper unless that helper is the customer-visible rule (price, date window, MRZ check digit).

## Inventory

### Page routes

| Path | Auth | Notes |
|---|---|---|
| `/` | public | Landing, `?para=` variants |
| `/escaner` | public diagnosis | No account required |
| `/resultado` | diagnosis restore | Empty state if no saved scan |
| `/cuenta` | public sign-in | Email magic link and Google |
| `/auth/continuar` | callback continue | |
| `/expediente`, `/expediente/[capitulo]`, `/expediente/revision` | permanent account | |
| `/pasaporte` | permanent account | Separate sensitive consent |
| `/grupo`, `/grupo/invitacion/[token]` | permanent account | |
| `/checkout`, `/checkout/sandbox` | permanent account | Sandbox only off Vercel |
| `/ds160`, `/practica`, `/radar` | permanent account | |
| `/agencia` | permanent account | Agency portal |
| `/agencias`, `/privacidad`, `/terminos` | public | |
| `/offline` | public | PWA fallback |
| 404 / error | public | Spanish recovery pages |

### API, webhook, cron

`POST /api/scan/answers`, `GET/POST /api/consent`, `GET /api/expediente`, `PUT .../answers`, `POST .../review`, `GET/POST .../outcome`, `POST .../second-attempt`, `GET /api/grupo`, `POST /api/grupo/members`, `DELETE /api/grupo/members/[memberId]`, `GET/POST/DELETE /api/groups/invites`, `GET/POST /api/groups/invites/accept`, `GET/POST /api/checkout`, `POST /api/checkout/quote`, `POST /api/checkout/sandbox`, `POST /api/checkout/withdrawal`, `GET /api/ds160`, `PUT .../ceac-meta`, `GET .../pdf`, `POST .../sign`, `GET/POST /api/practica`, `POST .../evaluate`, `POST .../complete`, `GET/POST/PATCH/DELETE /api/radar`, `POST /api/radar/confirm`, `POST /api/vault/passport`, `GET/POST /api/vault/passport/vision`, `GET /api/vault/status`, `GET /api/vault/export`, `POST /api/vault/delete`, `PATCH /api/vault/preferences`, `GET/POST/PATCH /api/agency`, `POST /api/messaging/unsubscribe`, `POST /api/webhooks/bold`, `GET/POST /api/whatsapp/webhook`, `GET /a/[codigo]`, `GET /auth/callback`, crons `reconcile-payments`, `vault-retention`, `sequences`, `ais-radar`, `jobs`, `rewrap-deks`.

### State machines

- Application: `escaner` → `expediente` → `ds160_listo` → `pagado` → `firmado` → `entrevista` / `entrevista_agendada` → `aprobada` | `negada_214b` → `segundo_intento`.
- Order: `pendiente` → `pagado` | `fallido` | `revision` → `reembolsado`.
- Radar: `paused` / `active` / `cooldown` / `awaiting_confirmation` / `rescheduled` / `revoked`. Charge state: `no_aplica` → `pendiente_confirmacion` → `cobrable` → `cobrado`.
- Group membership: titular + minors added by titular + invited adults. Cap 6.
- Consents: `datos_personales`, `datos_sensibles`, `menor_representado`, marketing. Latest row wins. Checkboxes start unchecked.

### Jobs, templates, env

Crons in `vercel.json`. WhatsApp templates include `radar_slot_found` and `radar_charge_link`, with Resend email fallback. Env branches: Bold sandbox/simulation, Turnstile, WhatsApp, KMS vs env vault key, AIS mock/live, `VISTOLY_E2E_SESSION`, `CRON_SECRET`, `AFFILIATE_COOKIE_SECRET`.

## Matrix

| id | area | scenario | expected behavior | test file/name | status |
|---|---|---|---|---|---|
| INV-01 | inventory | Every page route listed above exists and has metadata | Route renders or redirects; title in Spanish | `tests/e2e/public-routes.spec.ts` public routes | pass |
| INV-02 | inventory | Every API listed above rejects a missing session where the journey requires an account | 401 `Sesión requerida` or `Cuenta requerida` | `tests/integration/route-auth-smoke.test.ts` | pass |
| LEG-01 | legal | Personal-data consent is a separate unchecked checkbox | Checkbox starts unchecked; journey APIs return `consent_required` | `tests/e2e/auth.spec.ts`; `tests/integration/consent-gates.test.ts` | pass |
| LEG-02 | legal | Passport sensitive consent is separate from personal-data consent | Passport save returns 403 without current sensitive consent | `tests/unit/vault/passport-route.test.ts`; `tests/unit/vault/sensitive-consent.test.ts` | pass |
| LEG-03 | legal | Export returns the subject's records | Export includes passport, answers, consents | `tests/integration/vault-rights.test.ts` exports only the caller's decrypted records | pass |
| LEG-04 | legal | Export includes phone, orders, payments, membership, radar status, without AIS or provider secrets | Completeness without leaking credentials | `tests/integration/vault-rights.test.ts` exports phone, orders, payments... | fixed |
| LEG-05 | legal | Deletion requires `ELIMINAR MI CUENTA` | Wrong phrase 400; correct phrase shreds DEK and storage | `tests/unit/qa/customer-edge-cases.test.ts`; `tests/integration/vault-rights.test.ts` | pass |
| LEG-06 | legal | Deletion drops membership, revokes invites, keeps paid orders | PII gone; fiscal order row remains | `tests/integration/vault-rights.test.ts` removes membership and keeps paid orders | fixed |
| LEG-07 | legal | Never show visa approval % or promise approval | Public copy has no approval percent | `tests/e2e/public-routes.spec.ts`; `tests/unit/legal/seo-and-copy.test.ts` | pass |
| LEG-08 | legal | Consular fee USD 185 × n stays separate | Quote lines include USD fee; amount due now excludes it | `tests/unit/payments/pricing.test.ts`; `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| LEG-09 | legal | DS-160 price COP 199.000 + 149.000 extra, 1-6 people | 1=199000, 3=497000, 6=944000, 0 and 7 rejected | `tests/unit/payments/pricing.test.ts` | pass |
| LEG-10 | legal | Radar COP 100.000 per group, charged only after a verified earlier slot | Charge created only after AIS verification | `tests/integration/radar-charge.test.ts`; `tests/integration/radar-slot-found.test.ts` | pass |
| LEG-11 | legal | Free second attempt after 214(b) | Service fee 0; consular fee still separate | `tests/unit/payments/second-attempt.test.ts`; `tests/unit/payments/pricing.test.ts` | pass |
| LEG-12 | legal | Agency commission 20% | 199000 → 39800 | `tests/unit/agencies/commission.test.ts`; `tests/integration/affiliate-attribution.test.ts` | pass |
| LEG-13 | legal | Five business days retraction until final DS-160 | Window uses Bogota business days; PDF generation closes it | `tests/unit/payments/business-days.test.ts`; `tests/integration/checkout-bold.test.ts` | pass |
| LEG-14 | legal | Retraction skips Colombian holidays | 2026-12-08 does not count as a business day | `tests/unit/payments/business-days.test.ts` skips Colombian holidays | fixed |
| LEG-15 | legal | DS-160 declares assistance `YES — VISTOLY` | PDF and terms contain the declaration | `tests/unit/ds160/pdf.test.ts`; `tests/unit/legal/public-copy.test.ts` | pass |
| LEG-16 | legal | Forbidden copy absent | No `1 toque`, `Toca una respuesta`, `Demostración`, `Ejemplo ilustrativo` | `tests/unit/legal/seo-and-copy.test.ts`; e2e journey specs | pass |
| IN-01 | input | Passport names with tildes and ñ | Accepted | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| IN-02 | input | Blank, whitespace, oversized passport fields | Rejected | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| IN-03 | input | Passport number too short | Rejected | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| IN-04 | input | DS-160 email, date, sex, phone, passport invalid | Review and checkout blocked | `tests/unit/visa-engine/ds160-validate.test.ts`; `tests/integration/money-gate.test.ts` | pass |
| IN-05 | input | Leap day 2024-02-29 accepted; 2025-02-29 rejected | Calendar-valid dates only | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| IN-06 | input | Future birth date rejected | `birthDate` cannot be after today | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| IN-07 | input | Email with script tags rejected | Tight email pattern | `tests/unit/qa/customer-edge-cases.test.ts` | fixed |
| IN-08 | input | Scanner injection / unknown enum rejected | `purpose` must be a known value | `tests/unit/qa/customer-edge-cases.test.ts` | fixed |
| IN-09 | input | Scanner duration outside 3-90 rejected | 400 | `tests/unit/visa-engine/parse-answers.test.ts` | pass |
| IN-10 | input | Very long DS-160 text beyond maxLength | Treated as missing/invalid | `tests/unit/visa-engine/ds160-validate.test.ts` | pass |
| IN-11 | input | SQL/XSS strings in names | Stored as text; not executed; still length-checked | `tests/unit/qa/customer-edge-cases.test.ts` O'Connor-Pérez | pass |
| IN-12 | input | Empty checkout body | Uses the owner's group or 400 | `tests/integration/checkout-bold.test.ts` | pass |
| IN-13 | input | Malformed JSON on journey APIs | 400 `Cuerpo inválido` | `tests/integration/expediente-api.test.ts` | pass |
| DT-01 | dates | Payment Friday 23:30 Bogota uses Friday local date | Window counted in America/Bogota | `tests/unit/payments/business-days.test.ts` | pass |
| DT-02 | dates | Inverted or invalid clocks deny withdrawal | false | `tests/unit/payments/business-days.test.ts` | pass |
| DT-03 | dates | MRZ birth/expiry century window | ICAO specimen parses | `tests/unit/mrz/parse.test.ts` | pass |
| DT-04 | dates | Minor turns 18 on the Bogota calendar date | Checkout and final DS-160 require the adult's own consent | `tests/unit/expediente/adult-age.test.ts` | fixed |
| DT-05 | dates | Invite expires after 7 days | 410 | `tests/unit/groups/invites.test.ts` | pass |
| AUTH-01 | auth | Anonymous session on journey API | 401 `Cuenta requerida` | `tests/integration/idor-and-authz.test.ts` | pass |
| AUTH-02 | auth | Missing session | 401 | `tests/integration/route-auth-smoke.test.ts` | pass |
| AUTH-03 | auth | Permanent account required on journey pages | Redirect to `/cuenta` | `tests/e2e/auth.spec.ts` | pass |
| AUTH-04 | auth | Expired magic link | Spanish error and resend | `tests/e2e/auth.spec.ts` | pass |
| AUTH-05 | auth | Google vs email linking conflict | Recovery copy, no silent merge | `tests/unit/auth/google-sign-in.test.ts` | pass |
| AUTH-06 | auth | Signed out mid-flow | Next journey API 401; page redirects | `tests/e2e/auth.spec.ts` | needs-owner-coordination |
| AUTH-07 | auth | Post-sign-in routing, `/resultado` restore, email 422, anonymous cleanup | Returning user lands on the saved step | other agent in flight | needs-owner-coordination |
| IDOR-01 | security | Quote or checkout another owner's group | 404; no order created | `tests/integration/idor-and-authz.test.ts` | pass |
| IDOR-02 | security | Save answers or PDF for another traveler | >=403 | `tests/integration/idor-and-authz.test.ts`; `tests/integration/ds160-copilot.test.ts` | pass |
| IDOR-03 | security | Consent for another user's minor traveler | 403 | `tests/unit/vault/consent-route.test.ts` | pass |
| IDOR-04 | security | Export never includes another user's passport | Other ciphertext absent | `tests/integration/vault-rights.test.ts` | pass |
| IDOR-05 | security | Agency portal is zero-PII | No names, emails, passports | `tests/integration/agency-portal.test.ts` | pass |
| IDOR-06 | security | Storage object of another traveler | Export/download scoped to owned travelers | `tests/integration/vault-rights.test.ts` | pass |
| IDOR-07 | security | Cron without bearer | 401 | `tests/integration/route-auth-smoke.test.ts` | pass |
| IDOR-08 | security | RLS isolation script | Cross-user reads fail | `scripts/test-rls-isolation.sh`; `supabase/migrations/0018_data_isolation_hardening.sql` | pass |
| GRP-01 | groups | Group of 1 | Quote 199000 | `tests/unit/payments/pricing.test.ts` | pass |
| GRP-02 | groups | Group of 6 | Quote 944000; 7th rejected | `tests/unit/payments/pricing.test.ts`; `lib/expediente/service.ts` | pass |
| GRP-03 | groups | Minor without guardian or consent | 400 | `tests/integration/consent-gates.test.ts` | pass |
| GRP-04 | groups | Adult must join by private invite | Direct adult add rejected | `lib/expediente/service.ts` addGroupMember | pass |
| GRP-05 | groups | Invited adult declines / never accepts | Invite stays pending until TTL | `tests/unit/groups/invites.test.ts` | pass |
| GRP-06 | groups | Duplicate accept of one token | One winner, one 409 | `tests/integration/group-invite-accept.test.ts` | pass |
| GRP-07 | groups | Expired or revoked invite | 410 | `lib/groups/invites.ts` | pass |
| GRP-08 | groups | Titular cannot accept own invite | 400 | `lib/groups/invites.ts` | pass |
| GRP-09 | groups | Remove companion before payment | Membership dropped; companion keeps traveler | `tests/integration/group-invite-accept.test.ts` | pass |
| GRP-10 | groups | Add, invite, accept, or remove after paid DS-160 | 409; membership frozen | `tests/integration/paid-group-lock.test.ts` | fixed |
| GRP-11 | groups | Changing count after quote, before pay | Pending order amount updates; client amount ignored | `supabase/migrations/0014_scale_jobs_and_payment_safety.sql`; `tests/unit/payments/pricing.test.ts` | pass |
| GRP-12 | groups | Fulfill must not unlock a traveler beyond paid people_count | Extra unpaid traveler stays unpaid | `tests/integration/paid-group-lock.test.ts` | fixed |
| GRP-13 | groups | Adult companion answers hidden from titular | 403 / empty answers | `tests/integration/ds160-copilot.test.ts` | pass |
| PAY-01 | payments | Double submit reuses pending order | One pending DS-160 order | `tests/integration/checkout-bold.test.ts` | pass |
| PAY-02 | payments | Two tabs / quote change between quote and pay | Server recomputes amount | `tests/integration/money-gate.test.ts` | pass |
| PAY-03 | payments | Client price tampering ignored | Amount from server quote | `tests/unit/payments/pricing.test.ts` | pass |
| PAY-04 | payments | Invalid Bold webhook signature | 401 | `tests/integration/bold-webhook.test.ts` | pass |
| PAY-05 | payments | Replayed webhook | Idempotent 200 | `tests/integration/bold-webhook.test.ts` | pass |
| PAY-06 | payments | Out-of-order reject then approve | Later approval can still pay | `tests/integration/bold-webhook.test.ts` | pass |
| PAY-07 | payments | Amount mismatch | Order goes to `revision`, access stays locked | `tests/integration/bold-webhook.test.ts` | pass |
| PAY-08 | payments | Currency mismatch | Same as amount mismatch | `tests/integration/bold-webhook.test.ts` | pass |
| PAY-09 | payments | Declined payment | Order stays `pendiente` | `tests/integration/bold-webhook.test.ts` | pass |
| PAY-10 | payments | Pending forever | Reconcile cron polls Bold; no invented paid state | `app/api/cron/reconcile-payments/route.ts`; `tests/integration/bold-webhook-config.test.ts` | pass |
| PAY-11 | payments | Retraction inside 5 business days and before PDF | Order moves to `revision` | `lib/payments/checkout-state.ts` | pass |
| PAY-12 | payments | Retraction after window or after PDF | 409 | `lib/payments/checkout-state.ts` | pass |
| PAY-13 | payments | Paid then dossier edited | Status stays `pagado`; PDF revalidates answers | `tests/integration/expediente-api.test.ts`; `tests/integration/money-gate.test.ts` | pass |
| PAY-14 | payments | PDF regeneration after payment | Allowed only if answers still valid | `tests/integration/ds160-copilot.test.ts` | pass |
| PAY-15 | payments | Missing Bold keys never invent a paid order | 503 / simulation only off Vercel | `tests/integration/checkout-sandbox-guard.test.ts` | pass |
| PAY-16 | payments | Sandbox mark-paid of another owner's order | 404 | `tests/integration/checkout-sandbox-guard.test.ts` | pass |
| PAY-17 | payments | Withdrawal does not call Bold refund automatically | Payment-link API has no refund; order `revision`, ops and customer notified, refund due in 30 days | `lib/payments/checkout-state.ts` | fixed |
| PAY-18 | payments | Old Bold link after people-count change | Pending link cleared; amount mismatch goes to review and ops is notified | `lib/payments/supersede-link.ts` | fixed |
| RAD-01 | radar | Bad AIS credentials | Login failure, no silent success | `tests/unit/ais-radar/transport.test.ts` | pass |
| RAD-02 | radar | Locked AIS account | Cooldown / error, no charge | `lib/ais-radar/policy.ts` | pass |
| RAD-03 | radar | No earlier slot | Radar stays active; no charge | `tests/integration/radar-charge.test.ts` | pass |
| RAD-04 | radar | Slot found during charge failure | Resume radar; no paid unlock | `tests/integration/radar-review-fixes.test.ts` | pass |
| RAD-05 | radar | Consent revoked mid-run | Credentials can still be deleted via DELETE | `tests/integration/consent-gates.test.ts` | pass |
| RAD-06 | radar | Credential deletion | Encrypted AIS fields nulled | `lib/ais-radar/service.ts` revokeRadar | pass |
| RAD-07 | radar | Concurrent ticks | Claim/lease RPCs | `supabase/migrations/0015_message_claim_and_due_radar.sql` | pass |
| RAD-08 | radar | Proxy failure | Probe isolated from ticks | `tests/unit/ais-radar/proxy-probe.test.ts` | pass |
| RAD-09 | radar | WhatsApp template failure falls back to email | Email sent | `tests/integration/whatsapp.test.ts`; `tests/integration/radar-slot-found.test.ts` | pass |
| RAD-10 | radar | `/radar` without account | Redirect to `/cuenta` | journey audit PR 28 | pass |
| PAS-01 | passport | Camera denied | Manual entry path | `tests/e2e/pasaporte.spec.ts` | needs-owner-coordination |
| PAS-02 | passport | Unsupported or huge file | Rejected | `lib/vault/save-passport.ts`; `tests/unit/vault/save-passport.test.ts` | pass |
| PAS-03 | passport | Blurry image / OCR fail | Vision fallback only with consent and key | `tests/unit/vault/vision-route.test.ts` | pass |
| PAS-04 | passport | MRZ check-digit mismatch | Parse fails | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| PAS-05 | passport | Expired passport | Red coherence flag; checkout blocked | `tests/unit/qa/customer-edge-cases.test.ts` | pass |
| PAS-06 | passport | Passport expires <6 months after arrival | Amber flag; Colombia is on the CBP exemption list; not a hard block | `tests/unit/visa-engine/coherence-ds160.test.ts` | fixed |
| PAS-07 | passport | `/pasaporte` step 2 buttons | Expected: both actions reachable, >=44px | PR 27 | needs-owner-coordination |
| AGY-01 | agency | Invalid `/a/[code]` | Redirect home, no cookie | `tests/integration/affiliate-attribution.test.ts` | pass |
| AGY-02 | agency | Self-referral | No attribution, no commission | `tests/integration/affiliate-attribution.test.ts` does not attribute a group to an agency owned by the same traveler | fixed |
| AGY-03 | agency | Commission math 20% | 39800 on 199000 | `tests/unit/agencies/commission.test.ts` | pass |
| AGY-04 | agency | Attribution after cookie loss | No cookie, no attribution | `lib/agencies/attribution.ts` | pass |
| AGY-05 | agency | Tampered referral cookie | verify fails | `tests/integration/affiliate-attribution.test.ts` | pass |
| AGY-06 | agency | `/agencia` header | Expected visual header | PR 27 | needs-owner-coordination |
| DAT-01 | data | Export completeness | See LEG-04 | `tests/integration/vault-rights.test.ts` | fixed |
| DAT-02 | data | Deletion cascades storage files | Objects removed | `tests/integration/vault-rights.test.ts` | pass |
| DAT-03 | data | KMS-encrypted fields shredded with DEK | Ciphertext undecryptable | `tests/integration/vault-rights.test.ts`; `tests/unit/vault/kms-provider.test.ts` | pass |
| DAT-04 | data | Deletion with pending/paid orders | Orders retained; PII scrubbed | `tests/integration/vault-rights.test.ts` | fixed |
| DAT-05 | data | Retention cron deletes expired vault docs | Expired rows removed | `tests/unit/vault/retention-cron.test.ts` | pass |
| SEC-01 | security | Rate limit checkout / radar / webhook | 429 after budget | `lib/security/rate-limit.ts` | pass |
| SEC-02 | security | Rate limiter missing RPC fails closed | Sensitive routes return 429 with a Spanish message | `tests/unit/security/rate-limit-closed.test.ts` | fixed |
| SEC-03 | security | Turnstile failure or expired token | Checkout 403 | `tests/unit/security/turnstile.test.ts` | pass |
| SEC-04 | security | Turnstile production host allowlist | localhost rejected in production | `tests/unit/security/turnstile.test.ts` | pass |
| SEC-05 | security | Quote requires personal-data consent | 403 | `tests/integration/idor-and-authz.test.ts` | fixed |
| SEC-06 | security | Invite revoke requires personal-data consent | 403 | `app/api/groups/invites/route.ts` | fixed |
| SEC-07 | security | Malformed checkout groupId | 400 | `tests/integration/idor-and-authz.test.ts` | fixed |
| UX-01 | ux | Network offline / slow | Offline page and retry | `app/(app)/offline/page.tsx` | pass |
| UX-02 | ux | Reload at scanner step | First question remains | `tests/e2e/public-routes.spec.ts` | pass |
| UX-03 | ux | Back button / deep links | Permanent pages redirect if signed out | `tests/e2e/auth.spec.ts` | pass |
| UX-04 | ux | Browser storage cleared | Diagnosis restore from server when signed in | other agent `/resultado` | needs-owner-coordination |
| UX-05 | ux | Mobile 390x844 and desktop 1440x900 public pages | No horizontal overflow | `tests/e2e/public-routes.spec.ts` | pass |
| UX-06 | ux | Labels, focus, tap targets >=44px | Landing and journey tap targets | PR 27 | needs-owner-coordination |
| UX-07 | ux | Keyboard access on public pages | Headings and links reachable | `tests/e2e/public-routes.spec.ts` | pass |
| UX-08 | ux | Dossier Continuar with blank required fields | Stay on field, inline error | PR 27 | needs-owner-coordination |
| UX-09 | ux | No aplica, pickers, Guardar y salir, Cerrar sesión | Expected wizard behavior | PR 27 | needs-owner-coordination |
| UX-10 | ux | `/grupo` price breakdown and radar site names | Visible Option A math | PR 27 | needs-owner-coordination |
| UX-11 | copy | Spanish plurals and natural dates | WhatsApp/email dates | `tests/unit/messaging/colombian-dates.test.ts`; `tests/unit/messaging/whatsapp-template.test.ts` | pass |
| UX-12 | seo | 404 and 500 Spanish recovery | 404 heading and home link | `tests/e2e/public-routes.spec.ts` | pass |
| UX-13 | seo | robots.txt and sitemap.xml | Public pages listed; journey disallowed | `tests/unit/legal/seo-and-copy.test.ts`; `tests/e2e/public-routes.spec.ts` | fixed |
| UX-14 | seo | Landing meta title/description | Root layout metadata | `app/layout.tsx` | pass |
| UX-15 | visual | Landing snapshots | Baselines regenerated in the Playwright Docker image and compared again | `tests/visual/landing.spec.ts` | fixed |
| JOB-01 | jobs | Jobs cron unauthorized | 401 | `tests/integration/route-auth-smoke.test.ts` | pass |
| JOB-02 | jobs | Message drain lease | One worker drains | `supabase/migrations/0017_drain_lease.sql` | pass |
| JOB-03 | jobs | Vault rewrap cron | Unauthorized rejected | `tests/unit/vault/rewrap-cron.test.ts` | pass |
| ENV-01 | env | `NODE_ENV=test` allows Bold simulation only off Vercel | No paid invention on Vercel | `tests/unit/payments/bold.test.ts` | pass |
| ENV-02 | env | Missing KMS uses env vault key | Wrap/unwrap still works | `tests/unit/vault/crypto.test.ts` | pass |
| ENV-03 | env | WhatsApp unset falls back to email | Email path used | `tests/integration/whatsapp.test.ts` | pass |
| ENV-04 | env | `VISTOLY_E2E_SESSION` ignored on Vercel | Production cannot forge e2e cookies | `lib/auth/e2e-session.ts` | pass |

## Counts

| status | rows |
|---|---:|
| pass | 109 |
| fixed | 20 |
| fail | 0 |
| needs-owner | 0 |
| needs-owner-coordination | 10 |
| total | 139 |

## Coverage on this QA branch

`npm run test:coverage` after the new tests:

- Statements 77.39% (5592/7225)
- Branches 66.15% (3649/5516)
- Functions 83.38% (858/1029)
- Lines 80.44% (5156/6409)

100% line/branch on `lib/`, `app/api/`, webhooks, and jobs is not reached. The largest remaining gaps are live AIS transport branches, OCR/preprocess, and several route success paths. Every page route in the public set is exercised by Playwright on desktop 1440x900 and mobile 390x844.

### Coverage exclusions

- `lib/db/types.ts` — generated database types, no runtime behavior.
- `next.config.ts`, `playwright.config.ts`, `vitest.config.ts`, `eslint.config.mjs`, `postcss.config.mjs` — tool configuration, not server request handling.
- `lib/supabase/browser.ts` and `lib/scan/session.ts` — browser-only clients. They are outside the server coverage target, but they still have no direct unit test.
- Visual snapshot files under `tests/visual` — baselines, not application code.

## Migrations

- `supabase/migrations/0021_paid_group_membership_lock.sql` — merged in PR #32. The owner reported it applied in production. This QA branch did not apply it.

## Business decisions

Decision 3 is on main from PR #32. Decision 1 is implemented on PR #36.

1. Passport under six months: Colombia is on the CBP Six-Month Club exemption list (Six-Month Passport Validity Update, 18 December 2025, https://www.cbp.gov/sites/default/files/2025-12/Six-Month%20Passport%20Validity%20Update%2020251218.pdf). Do not block. Show an amber notice. Block only if the passport is expired, expires before arrival, or expires during the trip.
2. A traveler registered as a minor who is 18 or older on the Bogota calendar date at checkout or final DS-160 generation must consent from their own account. Guardian consent is not enough.
3. Bold payment-link API documents create and status only. There is no refund endpoint for payment links. Retraction moves the order to `revision`, emails the customer and `hola@vistoly.com`, and records a refund due date 30 calendar days out. Final DS-160 generation stays blocked while the order is in review.
4. A membership change clears the pending Bold link. If an old link is paid with a different amount, the order goes to `revision` and ops is notified. Access stays locked.
5. Rate-limit RPC missing or erroring fails closed on auth, checkout, payment webhook, radar, passport upload, export, delete, and invites. Public read-only pages do not call the limiter.
6. Visual baselines were regenerated in `mcr.microsoft.com/playwright:v1.66.1-noble` and the same image compared them successfully. `.github/workflows/visual-snapshots.yml` can compare or regenerate them on `workflow_dispatch`.
