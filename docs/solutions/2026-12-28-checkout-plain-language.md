# Checkout plain-language simplification

## Problem

A new customer read about 160 words on `/checkout` before the pay button (168 with the Turnstile instruction in production). The page mixed tax jargon, repeated the consular fee, advertised the optional radar price, and placed Ley 1581 consent in the middle of payment. Nested cards added visual noise at the moment of hesitation.

A later review found a second problem: `Empezar mi trámite` on `/resultado` opened `/checkout` before the DS-160 dossier was complete, and checkout decided consent from `localStorage`. A person who changed devices could be asked again, and payment could start before every traveler finished review.

## Decision

Keep prices, the payment processor integration, Turnstile, and server-side quoting unchanged. Change the checkout presentation, the visitor copy, and the journey that leads to payment.

- Lead with what is being purchased and the amount due today.
- Name the amount on the pay button, formatted like the total: `Pagar $ 199.000` for one person, `Pagar $ 348.000` for two. Keep `Continuar al DS-160` for a free second attempt.
- Keep `Pagas con PSE, Nequi, Bancolombia o tarjeta.` Do not name the processor on checkout buttons, loading states, error states, the sandbox pay page, or radar payment messages. Legal pages still name the processor.
- State the consular fee once: USD 185 per person, paid by the client, separately.
- Leave radar pricing on `/radar` unless `radarTotalCop > 0`.
- Keep Ley 1581 authorization as a separate unchecked checkbox. Returning customers skip it when the latest `consent_logs` row for `datos_personales` is granted.
- If the pay or continue button is pressed with the checkbox unchecked, keep the button clickable and show a clear message next to the checkbox. Nothing is saved and payment does not start.
- Move withdrawal, visa non-guarantee, and payment methods to short lines under the button, with a link to `/terminos`.
- Clarify that the 5 business days for withdrawal start after payment.
- Remove the repeated `Hoy pagas` line and the repeated DS-160 preparation subtitle.
- Keep SaaS, IVA, seller identity, and full withdrawal rules on `/terminos`.
- Flatten the nested card stack into a receipt plus a pay column. Mobile stays one column; desktop uses two columns so the total and the pay action stay visible together.
- Show a paid state instead of offering the pay button again.

## Journey

The free diagnosis and result stay local. No personal data is written to the server until the person checks the authorization box.

1. `/resultado` keeps `Guardar mi diagnóstico` as the secondary action. `Empezar mi trámite` opens the existing account screen at `/cuenta?next=/expediente`.
2. That account screen asks for one initially unchecked checkbox. After consent, the person continues to the dossier. A session that already has a current grant goes straight to the dossier.
3. Passport sensitive consent stays a separate checkbox before scanning.
4. The person completes and reviews the dossier, then pays. Checkout does not ask again when the server already has a current grant.
5. If checkout is reached without consent, the same checkbox appears. Consent is read from `consent_logs`, including later revocations, so it is not repeated across devices.
6. Invited adult companions must grant personal-data consent before accepting an invite or submitting dossier answers.

Users who skip saving return to `/resultado`. The diagnosis stays on the phone.

## Copy kept off checkout

`/terminos` still identifies GLEMO S.A.S., the SaaS description, IVA exclusion under Art. 476 num. 21, Bold methods, prices, consular fee, and retracto. Radar COP 100.000 remains on `/radar` and in the terms.

## References

Principles taken from production checkouts: order and total first, short conditions and links near the pay button. Structure was not copied.

- Preply checkout: https://mobbin.com/screens/a7025a0a-8b70-413b-aaa4-7b52ae595b53
- Airbnb confirm and pay: https://mobbin.com/screens/bcd5d2bf-5f5f-4b4b-9967-4fccc6e7450d
- GetYourGuide order summary: https://mobbin.com/screens/8e9f4980-401b-4e01-af4f-e790c2bb9c17
- Webflow pay button names the amount due today: https://mobbin.com/screens/4889ec50-c1e8-478c-abf3-46e2ef0b4851. Checkout follows that pattern with `Pagar $ 199.000`.
- Duolingo keeps terms as a short line under the pay button: https://mobbin.com/screens/a9d0df03-65f9-406a-818d-3368e9563a12
- Calm consent and continue: https://mobbin.com/flows/38549b00-2fe8-4fd1-914b-13c4905db245
- OKX unchecked authorization: https://mobbin.com/screens/23b5677c-ef9f-487f-b68e-6bbdc54b43a2
- Veeza visa preparation: https://veeza.ai/en
- Smashing Magazine on disabled buttons: https://www.smashingmagazine.com/2021/08/frustrating-design-patterns-disabled-buttons/
- Product constraints: `PRODUCT.md`, `docs/plans/2026-12-18-vistoly-mvp-implementation-plan.md` (AE1, AE6, R14), `docs/solutions/2026-12-28-turnstile-checkout-and-sentry.md`
- Ley 1581 de 2012 prior, express, informed authorization
- Ley 1480 de 2011 withdrawal window already published on `/terminos`

## Impeccable

Before the first checkout simplification: live detector on `/checkout` reported `nested-cards` at `p.mt-4.rounded-[14px]` on mobile and desktop.

After that pass: the same URL scan on 390×844 and 1440×900 returned no findings.

Before the journey correction: detector on `/cuenta` reported a low-contrast placeholder on `#cuenta-email` at 3.3:1 (`#878e8e` on `#ffffff`). The placeholder now uses `tinta-2`.

After the journey correction: detector scans of `/resultado`, `/cuenta?next=/expediente`, and `/checkout` returned no findings. Keep the flattened receipt. Do not reintroduce inner callout cards.
