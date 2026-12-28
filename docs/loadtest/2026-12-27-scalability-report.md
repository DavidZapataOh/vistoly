# Vistoly scalability and payment-integrity report

Date: 2026-12-27  
Environment: isolated local Next.js (`127.0.0.1:3100`) + Postgres 16 / PostgREST 12.2.3 stand-in.  
Not Vercel. Not hosted Supabase. Production, AIS, Bold, Resend, WhatsApp, and AI providers were not contacted.

Synthetic fleet: 5,000 users, 5,000 radar subscriptions, 1,500 expired vault documents, 200 pending DS-160 orders at COP 199,000, 300 queued messages, 40 expired `awaiting_confirmation` offers.

PostgREST `max-rows` was 1000, matching the hosted default that can silently truncate unbounded selects.

The first after-run left authenticated APIs slower at concurrency 100 (69.87 rps / p95 2407 ms before, 63.77 rps / p95 2641 ms after). That regression was profiled, not treated as noise. `/api/grupo` was the bottleneck: every GET upserted the same `visa_schemas` row and rewrote owner workspace rows. After caching the schema read and loading an existing workspace before writing, the mixed authenticated suite was repeated. A later round replaced the remaining `/api/grupo` hub load with batched member, application, traveler, invite, and progress reads.

## Before / after

| Scenario | Before | First after | Second after | Third after |
| --- | --- | --- | --- | --- |
| Public pages c10 | 0 errors, 98.43 rps, p95 139 ms | 0 errors, 109.89 rps, p95 145 ms | 0 errors, 96.53 rps, p95 187 ms | 0 errors, 131.93 rps, p95 122 ms |
| Public pages c50 | 0 errors, 127.10 rps, p95 451 ms | 0 errors, 159.54 rps, p95 374 ms | 0 errors, 153.66 rps, p95 363 ms | 0 errors, 164.26 rps, p95 368 ms |
| Public pages c100 | 0 errors, 148.50 rps, p95 776 ms | 0 errors, 183.22 rps, p95 602 ms | 0 errors, 132.63 rps, p95 915 ms | 0 errors, 186.78 rps, p95 582 ms |
| Public pages c200 | 0 errors, 179.86 rps, p95 1190 ms | 0 errors, 193.57 rps, p95 1074 ms | 0 errors, 182.18 rps, p95 1223 ms | 0 errors, 194.55 rps, p95 1085 ms |
| Authed APIs c10 | 0 errors, 38.31 rps, p95 572 ms | 0 errors, 39.92 rps, p95 439 ms | 0 errors, 40.90 rps, p95 532 ms | 0 errors, 86.96 rps, p95 168 ms |
| Authed APIs c50 | 0 errors, 57.87 rps, p95 1461 ms | 0 errors, 66.67 rps, p95 1268 ms | 0 errors, 66.29 rps, p95 1232 ms | 0 errors, 115.14 rps, p95 613 ms |
| Authed APIs c100 | 0 errors, 69.87 rps, p95 2407 ms | 0 errors, 63.77 rps, p95 2641 ms | 0 errors, 74.10 rps, p95 2024 ms | 0 errors, 120.66 rps, p95 1165 ms |
| Sequences | 14311 ms, evaluated 1128 (truncated) | 57621 ms, evaluated 5814 | 3003 ms, evaluated 5814 | 9358 ms, evaluated 5742, sent 5742 |
| `/api/grupo` c100 | not isolated | not isolated | 27.56 rps, p95 3832 ms | 113.38 rps, p95 1116 ms |

### Authenticated c100 repeats after the workspace fix

Five additional mixed authenticated runs at concurrency 100, 400 requests each, 0 errors:

| Run | Throughput | p95 |
| --- | --- | --- |
| 1 | 68.06 rps | 2353 ms |
| 2 | 78.02 rps | 1995 ms |
| 3 | 77.78 rps | 1899 ms |
| 4 | 72.24 rps | 2241 ms |
| 5 | 81.85 rps | 1940 ms |

Minimum throughput 68.06 rps. Maximum p95 2353 ms. The first-after regression is gone on this VM.

### `/api/grupo` after the dedicated rewrite

Five dedicated `/api/grupo` runs at concurrency 100, 200 requests each, 0 errors:

| Run | Throughput | p95 |
| --- | --- | --- |
| 1 | 114.42 rps | 1023 ms |
| 2 | 121.14 rps | 930 ms |
| 3 | 110.56 rps | 1004 ms |
| 4 | 115.21 rps | 1067 ms |
| 5 | 106.84 rps | 1138 ms |

Minimum throughput 106.84 rps. Maximum p95 1138 ms. Dedicated endpoint c100: 113.38 rps, p95 1116 ms.

## Radar with 1.5 s simulated AIS latency

Mock transport slept 1500 ms on each AIS call. Seeded radars already had a session and `needs_asc = true`, so a typical tick made two `getDays` calls. Concurrency stayed at 4. A single `/api/cron/ais-radar` invocation is capped at 240 s of tick work.

The earlier 8.9 minute fleet result used a local loop that invoked workers continuously. That measurement did not match production. The rerun fired `/api/cron/ais-radar` every 5 minutes and `/api/cron/jobs` every minute, and allowed those invocations to overlap.

| Measurement | Result |
| --- | --- |
| Single `/api/cron/ais-radar` duration | 246512 ms |
| Single invocation processed | 640 of 5000 |
| Single invocation throughput | 155.77 radars/min |
| Due remaining after that invocation | 360 |
| Minute-0 jobs | enqueued 8 `radar_tick_batch` jobs in 885 ms |
| Minute-1 jobs | 214478 ms, 8 radar jobs, processed 4360, due remaining 0 |
| Overlapping jobs at minutes 2 / 3 / 4 | 319 / 282 / 35 ms |
| Fleet drain | 300536 ms (5.0 min) from the first production-cadence fire |
| Checked / due at end | 5000 / 0 |
| Duplicate checks | 0 |
| Over 70 checks or 2 logins | 0 / 0 |
| Within 12-20 minutes | yes |

One Vercel invocation cannot check 5,000 radars at this latency. Production cadence still covered the fleet in 5.0 minutes because `/api/cron/jobs` ran the durable radar workers while the first AIS cron was still inside its 240 s budget.

## Jobs budget

`/api/cron/jobs` now keeps a 270 s internal budget inside the 300 s function limit. It drains radar alerts first, then runs radar jobs, then drains the remaining mail.

| Probe | Result |
| --- | --- |
| Sunday jobs with 300 queued messages | 465 ms, deferred 100, sent 0, queued remaining 300 |
| Monday jobs with 40 radar alerts, 800 checkout messages, and 5,000 due radars at 0 ms AIS latency | 30427 ms, under 270000 ms |
| Priority drain | sent 40 radar alerts |
| Radar jobs | 8 succeeded, due remaining 0 |
| Bulk drain | examined 1100, sent 1020, skipped 80 duplicate queued rows |
| Queued remaining / duplicate sent groups | 0 / 0 |

Sunday drain no longer reclaims deferred rows in a tight loop. A fully deferred batch stops that invocation; the next minute continues.

## Messaging

Official limits checked on 2026-12-27:

- Resend: 10 requests/second per team, shared across API keys. `POST /emails/batch` sends up to 100 emails and counts as one request. Source: https://resend.com/docs/api-reference/rate-limit and https://resend.com/docs/api-reference/emails/send-batch-emails
- WhatsApp Cloud API: 80 messages/second per business phone number by default, auto-upgrade to 1,000 mps if eligible. Pair limit: 1 message every 6 seconds to the same user. Sources: https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput and https://developers.facebook.com/docs/whatsapp/cloud-api/overview/

Drain now sends Resend batches of up to 100, with a default budget of 8 Resend requests/second. WhatsApp uses a separate 80 mps limiter and a 6-second pair limiter. Radar templates stay first. A second queued row for the same user, channel, and template is skipped after the first send. One drain lease keeps overlapping jobs from sending the same backlog.

A previous 2 emails/second drain was stopped after more than 26 minutes. At that rate 6,114 messages would take about 51 minutes. The interrupted run also left 169 duplicate `checkout_ready` sent groups. Those duplicates came from two queued inserts for the same users: 300 seed rows plus a later backlog insert. Drain now skips the second send.

Bounded Monday drain, local mock Resend only:

| Measurement | Result |
| --- | --- |
| Queued before | 850 (800 checkout_ready, 40 radar_slot_found, 10 duplicate checkout_ready) |
| First jobs invocation | 43155 ms, HTTP 200 |
| Priority drain | sent 40 radar alerts |
| Bulk drain | examined 810, sent 800, skipped 10 |
| Overlapping jobs invocation | HTTP 200 in 205 ms, drain `busy: true` |
| After | queued 0, sent 840, radar queued 0, duplicates 0 |

Sequences now queue allowed follow-ups and drain them through the same batch path. Monday sequences evaluated 5742 follow-ups and sent 5742 in 9358 ms.

Ley 2300 delivery probe from the previous round, using the local-only clock header:

- Sunday 2026-12-27 15:00 UTC: 5 queued transactional messages stayed queued (`deferred = 5`).
- Monday 2026-12-28 15:00 UTC: the mock Resend endpoint returned 500 on the first attempt for each recipient. The first Monday drain marked those rows failed. The second drain retried and sent.
- The 5 probe messages ended `sent = 5`, `failed = 0`, `duplicates = 0`.

## Overlapping jobs timeouts

During the stopped 2/s backlog test, a diagnostic `GET /api/cron/jobs` timed out at 20 s. Production cron fires jobs every minute. Each invocation then drained for up to 270 s at 2 emails/second, so several jobs requests stayed open together on one local Next process. Later requests waited behind that work and exceeded short client timeouts.

The bounded rerun started a second jobs request 250 ms after the first. The first invocation finished in 43155 ms. The overlapping invocation returned HTTP 200 in 205 ms with `busy: true` and left radar work available. Drain ownership is now exclusive for the lease window.

## Payment integrity

Measured with locally signed Bold webhooks and local checkout simulation. Real Bold was not called.

- 40 synthetic dossiers were completed to `ds160_listo`. Concurrent checkout returned 40 HTTP 200 responses in 532 ms. Each order then received 4 concurrent `SALE_APPROVED` webhooks.
- After that checkout wave: paid orders 42, duplicate payments 0, unfulfilled paid orders 0.
- Radar charge: 20 confirmations returned HTTP 200, each COP 100,000. Paid radar orders 20, duplicate radar payments 0, paid radar orders without service 0.
- Missing webhook: 8 checkouts, local Bold mock marked PAID, reconcile checked 209 and closed 8. Paid 8, unfulfilled 0, duplicate payments 0.
- Final integrity: paid orders 70, duplicate payments 0, unfulfilled paid orders 0.
- Shared IP: 20 distinct users posted checkout with the same `X-Forwarded-For`. HTTP 429 count: 0.

## What changed in this round

- `/api/grupo` loads group state without the full expediente hub.
- Jobs keep a 270 s budget, drain radar alerts first, run radar jobs, then drain remaining mail.
- Drain uses Resend `/emails/batch`, official provider budgets, radar priority, duplicate skipping, and an exclusive lease.
- Sequences queue follow-ups and drain them in batches.
- Additive migrations `0016_priority_message_claim.sql` and `0017_drain_lease.sql`. Both were applied only to the local load-test database.

## Diff review

Reviewed the branch diff against `main` for regressions, security, and migration compatibility.

- Migrations 0014 through 0017 are additive. They do not edit 0001-0013. Old application code can keep running while the new columns and functions exist.
- Load-test clock requires `VISTOLY_ALLOW_LOADTEST_CLOCK=true` and is disabled when `VERCEL` or `VERCEL_ENV` is set.
- `RESEND_API_URL` and `BOLD_API_URL` are honored only off Vercel.
- Checkout and radar activation limits stay per user id. Shared mobile or agency IPs are not the checkout limiter key.
- Live AIS still requires the configured proxy. Mock latency applies only to `MockAisTransport`.
- Payment fulfillment still depends on signed Bold events, unique payment events, and `mark_order_paid`. Duplicate webhooks did not create a second charge.
- Drain lease and priority claim RPCs are `security definer` and granted only to `service_role`.

## Activation still required

These integrations are implemented and inactive until the owner supplies credentials. This change does not create accounts or claim they are live.

| Component | Required to activate |
| --- | --- |
| AWS KMS | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `KMS_KEY_ID`, then `/api/cron/rewrap-deks` |
| Sentry | `SENTRY_DSN` |
| Cloudflare Turnstile | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` |
| Trigger.dev (optional) | `TRIGGER_SECRET_KEY`, `TRIGGER_API_URL` |
| Durable jobs / rate limits / order reuse | Apply migration 0014 on the existing free Supabase project at deploy time |
| Message leases and due-radar counts | Apply migration 0015 at deploy time |
| Radar-priority message claim | Apply migration 0016 at deploy time |
| Exclusive drain lease | Apply migration 0017 at deploy time |
| Bold reconcile | Existing `BOLD_IDENTITY_KEY` and webhook secret |

Supabase stays on the current free plan. No paid service was purchased.

## Limitations

- Local Postgres/PostgREST is not hosted Supabase or Vercel.
- AIS live traffic and the production proxy were not exercised.
- Radar used the mock transport with a fixed 1.5 s delay, not the live AIS site.
- Drain and sequences used a local Resend mock, not the live Resend API.
- WhatsApp limits are enforced in code; live WhatsApp was not contacted.
- One local Node process is not a 5,000-user production capacity measurement.
- `npm test`: 66 files, 306 tests passed. `npm run lint` and `npm run build` passed.
