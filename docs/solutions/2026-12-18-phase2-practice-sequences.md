# Phase 2 Block 5: interview practice, Ley 2300 sequences, and 214(b) second attempt

Interview practice cards are generated from the traveler's decrypted DS-160 answers. Evaluation returns only `Clara` or `Genera dudas` with a short Spanish reason. Optional AI phrasing uses `AI_GATEWAY_API_KEY` and falls back to the deterministic templates.

`message_log` and `revenue_ledger` are server-only. The yearly summary uses COP 183,309,000 as the 2026 3,500 UVT threshold and raises `vat_threshold_80_alert` at COP 146,647,200. Paid orders write the service fee only; the consular fee stays outside the ledger.

A verified `is_second_attempt` traveler pays COP 0 to Vistoly. When the group total is COP 0, checkout marks the order `pagado` without Wompi and unlocks `/ds160`. USD 185 × n is still shown as paid directly to the U.S. Embassy.

Migrations `0001`–`0007` stay unchanged. `0008_messaging_revenue.sql` adds the new tables, ledger trigger, and outcome transitions from `firmado`.
