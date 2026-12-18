# Phase 2 Block 4: DS-160 copilot, verification PDF, and checkout gate

The CEAC copilot stays locked until the group has a paid DS-160 order or the application is already `pagado` or later. Locked responses never include decrypted field values.

`applications.ceac_app_id_enc` stores the CEAC Application ID plus the security question and answer, encrypted with the traveler DEK. Migrations `0001`–`0007` stay unchanged. There is no `ds160_final_generated_at` column, so the PDF timestamp lives in `applications.ds160_progress.ds160_final_generated_at` and in a PII-free `event_logs` row of type `ds160_final_generated`. Withdrawal requests use `event_logs.type = withdrawal_requested` and move the paid order to `revision` for refund handling.

Checkout now requires every group member to be `ds160_listo` or later, rechecked on the server. `WOMPI_ENV` remains `sandbox` by default.

The verification PDF is generated with `pdf-lib` in the Node.js runtime. It mirrors CEAC page order, uses uppercase English values, and declares the preparer answer as `YES` with Vistoly as the assistant.
