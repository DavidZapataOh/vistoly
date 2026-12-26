# Phase 3 Block 1: AIS radar, WhatsApp, and verified Bold billing

The radar lives at `/radar`. Activation requires an explicit unchecked `radar_mandato` consent written to hash-chained `consent_logs` before AIS email, password, and `_yatri_session` are encrypted with AES-256-GCM. Kill-switch revoke sets `status = revoked` and nulls every encrypted AIS field.

`lib/ais-radar` polls Bogotá consulate facility 25 and optional CAS/ASC facility 26 between 05:00 and 23:00 America/Bogota, with a 12–20 minute jitter, a 70-check / 2-login daily budget, a 60-minute cooldown after three empty responses, and a fleet circuit breaker above 20% cooldown. Parsers fail closed on Cloudflare HTML or unexpected JSON. Mock transport is the default unless `AIS_TRANSPORT_MODE=live`.

WhatsApp Cloud API webhooks verify `X-Hub-Signature-256` against the raw body, dedupe on `whatsapp_inbound_events`, and honor `STOP`/`BAJA`. Outbound WhatsApp and email go through Ley 2300 `canContact` and `message_log`. Missing WhatsApp credentials fall back to Resend.

The radar fee is COP 100,000 per group, charged once, and only after an AIS re-read proves `newDate < previousDate`. `create_or_get_radar_order` is the atomic Bold order helper. A vanished slot resumes the radar and creates no order.

Migrations `0001`–`0009` stay unchanged. Apply `0010_ais_radar_and_whatsapp.sql` for the new tables, RLS, and payment helpers.
