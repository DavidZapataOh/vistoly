import { afterEach, describe, expect, it } from "vitest";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/security/turnstile";

describe("Turnstile verification", () => {
  const originalSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalSite = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = originalSecret;
    if (originalSite === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = originalSite;
  });

  it("does not claim Turnstile is active without keys", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    expect(isTurnstileConfigured()).toBe(false);
    await expect(verifyTurnstileToken({ token: null })).resolves.toEqual({ ok: true });
  });

  it("rejects a missing token when the secret is configured", async () => {
    process.env.TURNSTILE_SECRET_KEY = "turnstile-secret";
    await expect(verifyTurnstileToken({ token: "" })).resolves.toEqual({ ok: false, reason: "missing" });
  });
});
