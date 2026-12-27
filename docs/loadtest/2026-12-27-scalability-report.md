# Vistoly scalability and payment-integrity report

Date: 2026-12-27  
Environment: isolated local Next.js (`127.0.0.1:3100`) + Postgres 16 / PostgREST 12.2.3 stand-in.  
Not Vercel. Not hosted Supabase. Production, AIS, Bold, Resend, WhatsApp, and AI providers were not contacted.

Synthetic fleet: 5,000 users, 5,000 radar subscriptions, 1,500 expired vault documents, 200 pending DS-160 orders at COP 199,000, 300 queued messages, 40 expired `awaiting_confirmation` offers.

PostgREST `max-rows` was 1000, matching the hosted default that can silently truncate unbounded selects.

## Before / after

| Scenario | Before | After |
| --- | --- | --- |
| Public pages c10 | 0 errors, 98.43 rps, p95 139 ms | 0 errors, 109.89 rps, p95 145 ms |
| Public pages c50 | 0 errors, 127.10 rps, p95 451 ms | 0 errors, 159.54 rps, p95 374 ms |
| Public pages c100 | 0 errors, 148.50 rps, p95 776 ms | 0 errors, 183.22 rps, p95 602 ms |
| Public pages c200 | 0 errors, 179.86 rps, p95 1190 ms | 0 errors, 193.57 rps, p95 1074 ms |
| Authed APIs c10 | 0 errors, 38.31 rps, p95 572 ms | 0 errors, 39.92 rps, p95 439 ms |
| Authed APIs c50 | 0 errors, 57.87 rps, p95 1461 ms | 0 errors, 66.67 rps, p95 1268 ms |
| Authed APIs c100 | 0 errors, 69.87 rps, p95 2407 ms | 0 errors, 63.77 rps, p95 2641 ms |
| Vault retention | 35 ms, deleted 1000 of 1500 | 134 ms, deleted 1500 of 1500 |
| Sequences | 14311 ms, evaluated 1128 (truncated) | 57621 ms, evaluated 5814, drained 300 |
| Overlapping radar | both runs processed 960; 420 duplicate event keys; 1000 event rows visible | runs processed 2500 + 2500; 0 duplicate event keys; 5000 event rows; 40 expired offers released |
| Payment webhooks | 503, Bold unconfigured locally; lost-payment probe left order `pendiente` | 4 concurrent SALE_APPROVED webhooks returned 200; 1 payment row; order and application `pagado`; lost-payment retry fulfilled the second order |

Authenticated API p95 at concurrency 100 moved from 2407 ms to 2641 ms on this single local VM. Error rate stayed 0. Treat that latency delta as local noise, not a production capacity claim.

## Payment integrity

Measured after the fixes, using locally signed Bold webhooks and local checkout simulation. Real Bold was not called.

- Concurrent identical `SALE_APPROVED` webhooks: statuses `[200, 200, 200, 200]`, `paymentRows = 1`, `duplicateCharge = false`.
- Paid order fulfillment: application status `pagado`, `unfulfilledPaidOrder = false`, DB `unfulfilledPaidOrders = 0`.
- Lost-payment probe (event row inserted, then the same webhook retried): webhook 200, order `pagado`, `lostPayment = false`.
- Duplicate payments by `order_id`: 0.
- Concurrent `create_or_get_ds160_order` (8 parallel calls, follow-up probe): 1 pending order, amount COP 199,000, 0 paid orders.
- Checkout rate limit: 8 responses then HTTP 429.
- HTTP checkout against synthetic users returned 409 `dossier_not_ready` because seed dossiers have no DS-160 answers. That gate stayed closed and did not invent a paid order.

Radar budgets after the overlapping run: 0 subscriptions over 70 checks / 24h, 0 over 2 logins / 24h.

## Messaging window

The after run started Sunday 2026-12-27 17:24 America/Bogota. Ley 2300 does not allow Sunday sends. Drain deferred the original 300 queued messages. Sequences then queued 5,814 follow-ups for the next legal slot. Final queued count: 6,114. No message was marked sent.

## What changed

- Radar ticks claim due subscriptions with `SKIP LOCKED`, expire stale slot offers, and count the fleet in SQL.
- Retention, sequences, reconcile, and message drain paginate past the 1,000-row cap.
- AIS, Bold, Resend, and WhatsApp HTTP calls use timeouts. Live AIS still requires the configured proxy.
- Duplicate Bold events re-fulfill an unpaid order. Pending DS-160 checkout reuses one order per group.
- Durable Postgres jobs with leases and retries. Optional Trigger.dev dispatch only when `TRIGGER_SECRET_KEY` and `TRIGGER_API_URL` are set.
- Checkout Turnstile verification and Postgres rate limits. Both stay inactive or unused until configured, except rate limits which run after migration 0014.
- Sentry store reporting with the existing personal-data scrubber. Inactive until `SENTRY_DSN` is set.
- AWS KMS wrapping remains the existing Phase 2 path. New traveler keys use KMS only when `KMS_KEY_ID` is set.

Migration `0014_scale_jobs_and_payment_safety.sql` is additive and was applied only to the local load-test database.

## Activation still required

These integrations are implemented and inactive until the owner supplies credentials. This change does not create accounts or claim they are live.

| Component | Required to activate |
| --- | --- |
| AWS KMS | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `KMS_KEY_ID`, then `/api/cron/rewrap-deks` |
| Sentry | `SENTRY_DSN` |
| Cloudflare Turnstile | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` |
| Trigger.dev (optional) | `TRIGGER_SECRET_KEY`, `TRIGGER_API_URL` |
| Durable jobs / rate limits / order reuse | Apply migration 0014 on the existing free Supabase project at deploy time |
| Bold reconcile | Existing `BOLD_IDENTITY_KEY` and webhook secret; local load tests did not call Bold |

Supabase stays on the current free plan. No paid service was purchased.

## Limitations

- Local Postgres/PostgREST is not hosted Supabase or Vercel.
- AIS live traffic and the production proxy were not exercised.
- Bold payment-link status reconcile was skipped because no Bold identity key was present.
- Radar used the mock transport.
- One local Node process is not a 5,000-user production capacity measurement.
