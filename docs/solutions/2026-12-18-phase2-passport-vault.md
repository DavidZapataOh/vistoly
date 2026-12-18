# Phase 2 Block 2: passport MRZ and vault rights

Passport MRZ is parsed in the browser. ICAO 9303 TD3 check digits must pass before the review step. A failed check or low OCR confidence returns the traveler to a retake state. Manual entry stays available from consent, capture, and retry.

Happy-path scanning never uploads the image. The optional vision fallback requires sensitive consent and `fallbackAccepted: true`, and it stays hidden when `AI_GATEWAY_API_KEY` is unset. Keeping an encrypted image is a separate opt-in, unchecked by default.

OCR loads `tesseract.js` `worker.min.js` and the SIMD LSTM core from `/ocr/` on this origin, so passport pixels are not processed by third-party CDN JavaScript. The English traineddata file stays on the default language CDN because it is about 3 MB and would push the self-hosted set over the 5 MB budget. Devices without SIMD still need the non-SIMD core from that same size constraint; manual entry remains available if OCR cannot start.

`POST /api/vault/passport` encrypts confirmed fields with the traveler DEK and stores them in `vault_documents` for 180 days. Image bytes are encrypted server-side before they reach the private `vault` bucket.

Account deletion cannot remove `profiles` while `consent_logs.subject_id` uses `ON DELETE RESTRICT`, and `consent_logs` is append-only. Deletion therefore sets `travelers.dek_wrapped` to null, stamps `deleted_at`, removes vault objects, scrubs profile PII, and disables the auth user when a hard delete would fail. Consent audit rows stay intact.
