# Turnstile checkout reliability and Sentry server reporting

## Root causes

Production checkout used implicit Turnstile rendering inside a React client component:

- The widget container used `class="cf-turnstile"` and a raw `<script>` tag.
- Cloudflare's implicit scanner mutates that container as soon as `api.js` loads.
- When the cached script ran before hydration, the server HTML (empty container) no longer matched the client DOM. React raised minified error `#418`.
- Hydration recovery replaced the mutated node. Implicit rendering does not rescan later mounts, so the container could stay empty.
- Leaving `/checkout` unmounted the widget without `turnstile.remove()`, which produced `Cannot find Widget`.
- `Pagar con Bold` stayed enabled with no token. `POST /api/checkout` then returned 403.

Sentry's production project contained only the setup activation event. Most route handlers caught exceptions and returned 500 without calling `captureServerException`. There was no `instrumentation.ts` `onRequestError` hook, and reported events omitted stack frames.

## Fix

- Render Turnstile explicitly after hydration with `api.js?render=explicit`.
- Keep the widget ID, reset it after a consumed or failed checkout attempt, and remove it on unmount.
- Handle expiry, timeout, load failure, and retry in Spanish. Retry reloads `api.js` when the script never became ready.
- Keep the pay button disabled until a token exists when a site key is configured.
- Keep Siteverify fail-closed. Require `success`, action `checkout`, and an allowlisted hostname.
- Keep the production hostname allowlist aligned with the Cloudflare widget domains: `vistoly.com`, `www.vistoly.com`, and `vistoly.vercel.app`.
- Report handled route failures and unhandled Next.js request errors to Sentry after PII scrubbing, including stack frames.
- After payment-critical work, the authenticated `/api/cron/jobs` schedule rewraps remaining active `dek_provider='env'` traveler keys in batches of 10. Each rewrap verifies a KMS round trip. There is no recurring synthetic KMS check, so maintenance makes no KMS calls once no env-wrapped keys remain. Failures stay isolated to one traveler, and the scan rotates every minute so a persistently failing row cannot starve later rows. Compare-and-swap updates skip concurrent writers and deleted travelers. `VAULT_MASTER_KEY_ENV` stays in place. When a rewrap happens or fails, the job writes a scrubbed log with only status and counts.

## UI references

The approved checkout layout stays the same. The only visitor-facing additions are the Turnstile widget already required in production, Spanish status copy, a retry control that reuses the existing secondary button style, and a disabled pay button until a token exists.

- Cloudflare recommends explicit rendering for SPAs and dynamic content, `turnstile.remove()` on teardown, and `turnstile.reset()` after a consumed token: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
- Cloudflare's advanced form example keeps submit disabled until the success callback, and disables it again on error or expiry: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
- Cloudflare documents `expired-callback`, `timeout-callback`, `error-callback`, automatic retry, and Spanish `language: "es"`: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/ and https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/
- Tokens expire after 300 seconds and are single-use, so checkout must obtain a fresh token after a failed POST: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- Comparable products keep the primary payment action gated until a required verification step completes. Examples: [AWS security verification with Reset](https://mobbin.com/screens/ec624ee1-a55c-4099-8de9-f6d0a5bfa149), [Monarch billing verification before Continue](https://mobbin.com/screens/44293621-b65c-4bb9-ac7c-ca0c53267b41), [Contra checkout that withholds Submit order until terms are accepted](https://mobbin.com/screens/2f359d93-bbab-434f-a921-e0becbc3e5f0).

## References

- Cloudflare Turnstile client-side rendering: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
- Cloudflare Turnstile widget configuration and callbacks: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
- Cloudflare Turnstile client-side errors and retry: https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/
- Cloudflare Turnstile Siteverify: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- Next.js App Router explicit Turnstile pattern: `api.js?render=explicit`, `onReady`, retained widget ID, reset after submit
- Next.js `instrumentation.ts` `onRequestError`: https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
