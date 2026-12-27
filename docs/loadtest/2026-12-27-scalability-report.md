# Vistoly scalability and payment-integrity report

Date: 2026-12-27  
Environment: isolated local Next.js (`127.0.0.1:3100`) + Postgres 16 / PostgREST 12.2.3 stand-in.  
Not Vercel. Not hosted Supabase. Production, AIS, Bold, Resend, WhatsApp, and AI providers were not contacted.

Synthetic fleet: 5,000 users, 5,000 radar subscriptions, 1,500 expired vault documents, 200 pending DS-160 orders at COP 199,000, 300 queued messages, 40 expired `awaiting_confirmation` offers.

PostgREST `max-rows` was 1000, matching the hosted default that can silently truncate unbounded selects.

The first after-run left authenticated APIs slower at concurrency 100 (69.87 rps / p95 2407 ms before, 63.77 rps / p95 2641 ms after). That regression was profiled, not treated as noise. `/api/grupo` was the bottleneck: every GET upserted the same `visa_schemas` row and rewrote owner workspace rows. After caching the schema read and loading an existing workspace before writing, the mixed authenticated suite was repeated.

## Before / after

| Scenario | Before | First after | Second after |
| --- | --- | --- | --- |
| Public pages c10 | 0 errors, 98.43 rps, p95 139 ms | 0 errors, 109.89 rps, p95 145 ms | 0 errors, 96.53 rps, p95 187 ms |
| Public pages c50 | 0 errors, 127.10 rps, p95 451 ms | 0 errors, 159.54 rps, p95 374 ms | 0 errors, 153.66 rps, p95 363 ms |
| Public pages c100 | 0 errors, 148.50 rps, p95 776 ms | 0 errors, 183.22 rps, p95 602 ms | 0 errors, 132.63 rps, p95 915 ms |
| Public pages c200 | 0 errors, 179.86 rps, p95 1190 ms | 0 errors, 193.57 rps, p95 1074 ms | 0 errors, 182.18 rps, p95 1223 ms |
| Authed APIs c10 | 0 errors, 38.31 rps, p95 572 ms | 0 errors, 39.92 rps, p95 439 ms | 0 errors, 40.90 rps, p95 532 ms |
| Authed APIs c50 | 0 errors, 57.87 rps, p95 1461 ms | 0 errors, 66.67 rps, p95 1268 ms | 0 errors, 66.29 rps, p95 1232 ms |
| Authed APIs c100 | 0 errors, 69.87 rps, p95 2407 ms | 0 errors, 63.77 rps, p95 2641 ms | 0 errors, 74.10 rps, p95 2024 ms |
| Vault retention | 35 ms, deleted 1000 of 1500 | 134 ms, deleted 1500 of 1500 | 137 ms, deleted 1500 of 1500 |
| Sequences | 14311 ms, evaluated 1128 (truncated) | 57621 ms, evaluated 5814 | 3003 ms, evaluated 5814 |
| Overlapping radar | both runs processed 960; 420 duplicate event keys | 2500 + 2500; 0 duplicate event keys | 2500 + 2500; 0 duplicate event keys; 40 expired offers released |

### Authenticated c100 repeats after the workspace fix

Five additional mixed authenticated runs at concurrency 100, 400 requests each, 0 errors:

| Run | Throughput | p95 |
| --- | --- | --- |
| 1 | 68.06 rps | 2353 ms |
| 2 | 78.02 rps | 1995 ms |
| 3 | 77.78 rps | 1899 ms |
| 4 | 72.24 rps | 2241 ms |
| 5 | 81.85 rps | 1940 ms |

Minimum throughput 68.06 rps. Maximum p95 2353 ms. The first-after regression is gone on this VM. One repeat sat near the original before throughput; the other four were faster, and every repeat p95 was below the original 2407 ms.

Per-endpoint c100 after the fix, 200 requests each:

| Endpoint | Throughput | p95 |
| --- | --- | --- |
| `/api/expediente` | 74.10 rps | 1701 ms |
| `/api/grupo` | 27.56 rps | 3832 ms |
| `/api/radar` | 132.01 rps | 817 ms |
| `/api/checkout` GET | 103.31 rps | 1094 ms |

`/api/grupo` remains the slowest authenticated read because it still loads the full group hub. The serialized `visa_schemas` upsert is no longer on that path.

## Radar with 1.5 s simulated AIS latency

Mock transport slept 1500 ms on each AIS call. Seeded radars already had a session and `needs_asc = true`, so a typical tick made two `getDays` calls. Concurrency stayed at 4. A single `/api/cron/ais-radar` invocation is capped at 240 s of tick work.

| Measurement | Result |
| --- | --- |
| Single invocation duration | 245318 ms |
| Single invocation processed | 640 of 5000 |
| Single invocation throughput | 156.53 radars/min |
| Due remaining after that invocation | 4360 |
| Workers enqueued | 8 `radar_tick_batch` jobs |
| Fleet drain | 534354 ms (8.9 min) from the start of the single invocation |
| Checked / due at end | 5000 / 0 |
| Duplicate checks | 0 |
| Over 70 checks or 2 logins | 0 / 0 |
| Within 20 minutes | yes |

One Vercel invocation cannot check 5,000 radars at this latency. The radar cron now enqueues durable `radar_tick_batch` jobs, `/api/cron/jobs` runs every minute, and one jobs invocation processes up to 6 radar jobs in parallel with `SKIP LOCKED` claims. On this local run that finished the fleet in 8.9 minutes, inside the 12-20 minute check interval.

## Messaging

Sequences now batch-load profiles, travelers, applications, consents, and message history, then insert in chunks of 200. Drain claims due rows with `claim_due_messages` (`SKIP LOCKED`) and processes at most 200 messages per invocation.

Sunday drain deferred queued mail. Sequences evaluated 5814 follow-ups in 3003 ms, down from 57621 ms.

Ley 2300 delivery probe, using the local-only clock header:

- Sunday 2026-12-27 15:00 UTC: 5 queued transactional messages stayed queued (`deferred = 5`).
- Monday 2026-12-28 15:00 UTC: the mock Resend endpoint returned 500 on the first attempt for each recipient. The first Monday drain marked those rows failed. The second drain retried and sent.
- The 5 probe messages ended `sent = 5`, `failed = 0`, `duplicates = 0`.
- Two concurrent Monday drains after that created no second sent row.

## Payment integrity

Measured with locally signed Bold webhooks and local checkout simulation. Real Bold was not called.

- 12 synthetic dossiers were completed and reviewed to `ds160_listo`. Concurrent checkout returned 12 HTTP 200 responses and 12 orders in 187 ms.
- Each order then received 4 concurrent `SALE_APPROVED` webhooks. Every webhook returned 200.
- Final paid orders: 14 (the 12 checkout orders plus the earlier integrity probes). Duplicate payments by `order_id`: 0. Paid DS-160 orders left unfulfilled: 0.
- Concurrent identical webhooks on the earlier probe: statuses `[200, 200, 200, 200]`, 1 payment row.
- Lost-payment retry still fulfilled the unpaid order.
- Concurrent `create_or_get` checkout: 8 HTTP 200 responses, 1 pending order, 0 paid orders.
- Checkout rate limit: 8 responses then HTTP 429. The limiter key is `checkout:{userId}`.
- Shared IP: 20 distinct users posted checkout with the same `X-Forwarded-For`. HTTP 429 count: 0. Incomplete dossiers returned 409; three ready dossiers from the previous checkout setup returned 200.

## What changed in this round

- `/api/grupo` and other workspace reads no longer upsert `visa_schemas` or rewrite an already complete owner workspace on every request.
- Sequences and drain batch database reads. Drain claims with a lease instead of a `sending` status, which the `message_log` check constraint rejects.
- Radar ticks can fan out through durable jobs. Jobs cron claims a 300 s lease and runs radar batches in parallel.
- Local-only load-test clock and Resend origin overrides are ignored on Vercel.
- Bold webhook rate limit is 600 requests per IP per minute so a provider retry burst is less likely to 429.
- Additive migration `0015_message_claim_and_due_radar.sql`: `message_log.claimed_until` / `claimed_by`, `count_due_radar_subscriptions`, `claim_due_messages`. Applied only to the local load-test database. Currently deployed drain code ignores the new columns.

## Diff review

Reviewed the branch diff against `main` for regressions, security, and migration compatibility.

- Migrations 0014 and 0015 are additive. They do not edit 0001-0013. Old application code can keep running while the new columns exist.
- Load-test clock requires `VISTOLY_ALLOW_LOADTEST_CLOCK=true` and is disabled when `VERCEL` or `VERCEL_ENV` is set.
- `RESEND_API_URL` is honored only off Vercel, so production mail cannot be redirected by that variable.
- Checkout and radar activation limits stay per user id. Shared mobile or agency IPs are not the checkout limiter key.
- Live AIS still requires the configured proxy. Mock latency applies only to `MockAisTransport`.
- Payment fulfillment still depends on signed Bold events, unique payment events, and `mark_order_paid`. Duplicate webhooks did not create a second charge.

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
| Bold reconcile | Existing `BOLD_IDENTITY_KEY` and webhook secret; local load tests did not call Bold |

Supabase stays on the current free plan. No paid service was purchased.

## Limitations

- Local Postgres/PostgREST is not hosted Supabase or Vercel.
- AIS live traffic and the production proxy were not exercised.
- Bold payment-link status reconcile was skipped because no Bold identity key was present.
- Radar used the mock transport with a fixed 1.5 s delay, not the live AIS site.
- One local Node process is not a 5,000-user production capacity measurement.
- `/api/grupo` p95 at dedicated concurrency 100 is still 3832 ms on this VM.
