# Phase 3 Block 1: AIS radar, WhatsApp, and verified Bold billing

The radar lives at `/radar`. Activation requires an explicit unchecked `radar_mandato` consent written to hash-chained `consent_logs` before AIS email, password, and `_yatri_session` are encrypted with AES-256-GCM. Kill-switch revoke sets `status = revoked` and nulls every encrypted AIS field.

`lib/ais-radar` polls Bogotá consulate facility 25 and optional CAS/ASC facility 26 between 05:00 and 23:00 America/Bogota, with a 12–20 minute jitter, a 70-check / 2-login daily budget, a 60-minute cooldown after three empty responses, and a fleet circuit breaker above 20% cooldown. Parsers fail closed on Cloudflare HTML or unexpected JSON. Mock transport is the default unless `AIS_TRANSPORT_MODE=live`.

WhatsApp Cloud API webhooks verify `X-Hub-Signature-256` against the raw body, dedupe on `whatsapp_inbound_events`, and honor `STOP`/`BAJA`. Outbound WhatsApp and email go through Ley 2300 `canContact` and `message_log`. Missing WhatsApp credentials fall back to Resend.

The radar fee is COP 100,000 per group, charged once, and only after an AIS re-read proves `newDate < previousDate` and `newDate === pending_slot_date`. Live `readConfirmedAppointment` loads `/{country}/niv/schedule/{id}/continue_actions`, follows `a[href*="/groups/"]`, and parses `<p class="consular-appt">` on the group page. `parseConfirmedAppointment` accepts only explicit AIS markers (`data-appointment-date`, `.consular-appt`, `Consular Appointment:`, `Cita Consular:`). `create_or_get_radar_order` is the atomic Bold order helper. A vanished or mismatched slot resumes the radar and creates no order. Paying a radar order does not unlock DS-160.

WhatsApp numbers are normalized to Colombia E.164, encrypted in `profiles.phone_enc`, and matched inbound by `profiles.phone_hash`. Expired AIS cookies are cleared and renewed within the 2-login budget; transient AIS failures cool down with backoff. Hard credential failures stay in `error` until the owner taps Reintentar.

Migrations `0001`–`0009` stay unchanged. Apply `0010_ais_radar_and_whatsapp.sql` for the new tables, RLS, and payment helpers.
