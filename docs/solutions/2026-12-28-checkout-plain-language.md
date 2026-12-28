# Checkout plain-language simplification

## Problem

A new customer read about 160 words on `/checkout` before `Pagar con Bold` (168 with the Turnstile instruction in production). The page mixed tax jargon, repeated the consular fee, advertised the optional radar price, and placed Ley 1581 consent in the middle of payment. Nested cards added visual noise at the moment of hesitation.

## Decision

Keep prices, Bold, Turnstile, and server-side quoting unchanged. Change only the checkout presentation and visitor copy.

- Lead with what is being purchased and the amount due today.
- State the consular fee once: USD 185 per person, paid by the client, separately.
- Leave radar pricing on `/radar` unless `radarTotalCop > 0`.
- Keep Ley 1581 authorization as a separate unchecked checkbox, after the total and before pay, so the person authorizes a known purchase. Returning customers who already granted consent skip the checkbox.
- Move withdrawal, visa non-guarantee, and payment methods to short lines under the button, with a link to `/terminos`.
- Keep SaaS, IVA, seller identity, and full withdrawal rules on `/terminos`.
- Flatten the nested card stack into a receipt plus a pay column. Mobile stays one column; desktop uses two columns so the total and the pay action stay visible together.
- Show a paid state instead of offering `Pagar con Bold` again.

## Copy kept off checkout

`/terminos` still identifies GLEMO S.A.S., the SaaS description, IVA exclusion under Art. 476 num. 21, Bold methods, prices, consular fee, and retracto. Radar COP 100.000 remains on `/radar` and in the terms.

## References

Principles taken from production checkouts: order and total first, short conditions and links near the pay button. Structure was not copied.

- Preply checkout: https://mobbin.com/screens/a7025a0a-8b70-413b-aaa4-7b52ae595b53
- Airbnb confirm and pay: https://mobbin.com/screens/bcd5d2bf-5f5f-4b4b-9967-4fccc6e7450d
- GetYourGuide order summary: https://mobbin.com/screens/8e9f4980-401b-4e01-af4f-e790c2bb9c17
- Webflow pay button names the amount due today: https://mobbin.com/screens/4889ec50-c1e8-478c-abf3-46e2ef0b4851
- Duolingo keeps terms as a short line under the pay button: https://mobbin.com/screens/a9d0df03-65f9-406a-818d-3368e9563a12
- Product constraints: `PRODUCT.md`, `docs/plans/2026-12-18-vistoly-mvp-implementation-plan.md` (AE1, AE6, R14), `docs/solutions/2026-12-28-turnstile-checkout-and-sentry.md`
- Ley 1581 de 2012 prior, express, informed authorization
- Ley 1480 de 2011 withdrawal window already published on `/terminos`

## Impeccable

Before: live detector on `/checkout` reported `nested-cards` at `p.mt-4.rounded-[14px]` on mobile and desktop.

After: the same URL scan on 390×844 and 1440×900 returned no findings. Keep the flattened receipt. Do not reintroduce inner callout cards.
