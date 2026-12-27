import { fetchWithTimeout } from "@/lib/http/timeout";

export function isTurnstileConfigured(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY?.trim() && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim());
}

export async function verifyTurnstileToken(input: {
  token: unknown;
  ip?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true } | { ok: false; reason: "missing" | "invalid" | "unavailable" }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    // Turnstile is implemented but inactive until the owner sets the keys.
    return { ok: true };
  }
  if (typeof input.token !== "string" || !input.token.trim()) {
    return { ok: false, reason: "missing" };
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: input.token.trim(),
    });
    if (input.ip) body.set("remoteip", input.ip);
    const response = await fetchWithTimeout(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      10_000,
      input.fetchImpl ?? fetch,
    );
    const payload = (await response.json()) as { success?: boolean };
    return payload.success === true ? { ok: true } : { ok: false, reason: "invalid" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
