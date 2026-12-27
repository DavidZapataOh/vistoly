# Phase 3 completion receipt

Phase 3 closes the radar, family, agency, PWA, and verification work on top of the Phase 2 vault and DS-160 flow. Blocks 1 and 2 landed in PR #13 and PR #14. Block 3 adds the installable Brandkit D1 PWA, PII-scrubbed observability, and the full-flow Playwright suite.

## Blocks and units

| Block | Units | Outcome |
|---|---|---|
| 1 | U22–U25 | AIS radar engine, WhatsApp webhook with Resend fallback, verified one-time COP 100,000 Bold radar charge |
| 2 | U26–U28 | Private adult family invites, 6-member cap, `/a/[codigo]` attribution, zero-PII `/agencia` portal |
| 3 | U29–U30 | Installable D1 PWA, `/offline` fallback, PII scrubber, full-flow E2E, this receipt |

## U29 — PWA, performance, and observability

- `app/manifest.ts` publishes the D1 identity: `start_url=/escaner`, `lang=es-CO`, `theme_color=#0B5351`, `background_color=#F6F8F7`.
- `public/icons/` holds 192, 512, maskable 512, and Apple 180 PNGs derived from the Encaje mark.
- `public/sw.js` precaches `/offline` and static icons, uses network-first navigation with an offline fallback, and never intercepts `/api/*`, `/cuenta`, `/pasaporte`, `/expediente`, `/ds160`, `/grupo`, `/radar`, `/checkout`, `/agencia`, or `/a/*`.
- `/offline` explains that sensitive visa data is not stored for offline use.
- The install banner mounts only on `app/(app)` routes, stays hidden in standalone mode, and uses a 14-day dismiss cooldown.
- `lib/observability/scrub.ts` redacts emails, phones, passports, MRZ lines, JWTs, cookies, AIS secrets, invite tokens, and encryption fields before PostHog or server logs.

## U30 — Verification

Local gates for Block 3:

- `npm run lint`: clean
- `npm test`: 58 files, 255 tests passed
- `npm run build`: succeeded, including `/offline` and `/manifest.webmanifest`
- Playwright E2E: existing suites plus `tests/e2e/full-flow.spec.ts`, 86 tests passed on desktop and mobile
- Visual QA: `/offline`, `/escaner` with the install banner, and `/` without the banner, on desktop and mobile

The landing visual snapshot suite on `main` already fails against stale `/`, `/privacidad`, and `/terminos` baselines after the GLEMO legal copy update. Block 3 does not change those pages.

The full-flow suite covers affiliate attribution, scanner to result, sensitive consent, passport, expediente, DS-160 gate, Bold sandbox checkout, radar mandate and verified earlier slot, family invite privacy and capacity, agency zero-PII commissions, PWA assets, and fail-closed account deletion.

## Security and compliance

- Ley 1581 de 2012: passport, MRZ, DS-160, AIS credentials, and vault payloads stay out of the service worker cache and observability payloads.
- Operator identity remains GLEMO S.A.S., NIT 902.091.972-5, Medellín, Antioquia, Colombia. No street address is published.
- Landing v5 visual fidelity is unchanged. The install banner does not mount on `/`.
- Account deletion still requires `ELIMINAR MI CUENTA` and crypto-shreds traveler DEKs.

## Remaining external production gates

These items stay outside the repository and must be completed before a production radar or WhatsApp launch:

1. Meta WhatsApp Cloud API credentials (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, verify token, app secret).
2. IPRoyal Colombia residential proxy plus a 7-day AIS soak test without a soft-ban.
3. Agency default commission confirmed at 20% (2000 bps). Apply `supabase/migrations/0012_agency_default_commission_20pct.sql`.
4. Legal review of `radar_mandato_v1`.
