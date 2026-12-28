import { afterEach, describe, expect, it, vi } from "vitest";
import {
  expectedTurnstileHostnames,
  isTurnstileConfigured,
  verifyTurnstileToken,
} from "@/lib/security/turnstile";

describe("Turnstile verification", () => {
  const originalSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalSite = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const originalHosts = process.env.TURNSTILE_HOSTNAMES;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalVercelEnv = process.env.VERCEL_ENV;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = originalSecret;
    if (originalSite === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = originalSite;
    if (originalHosts === undefined) delete process.env.TURNSTILE_HOSTNAMES;
    else process.env.TURNSTILE_HOSTNAMES = originalHosts;
    if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalVercelEnv;
    vi.unstubAllGlobals();
  });

  function configureTurnstile() {
    process.env.TURNSTILE_SECRET_KEY = "turnstile-secret";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "turnstile-site";
    process.env.NEXT_PUBLIC_APP_URL = "https://vistoly.com";
    process.env.TURNSTILE_HOSTNAMES = "vistoly.com,www.vistoly.com";
    process.env.VERCEL_ENV = "production";
  }

  it("does not claim Turnstile is active without keys", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    expect(isTurnstileConfigured()).toBe(false);
    await expect(verifyTurnstileToken({ token: null })).resolves.toEqual({ ok: true });
  });

  it("rejects a missing token when the secret is configured", async () => {
    configureTurnstile();
    await expect(verifyTurnstileToken({ token: "" })).resolves.toEqual({ ok: false, reason: "missing" });
  });

  it("rejects an oversized token before calling Siteverify", async () => {
    configureTurnstile();
    const fetchImpl = vi.fn();
    await expect(
      verifyTurnstileToken({ token: "a".repeat(2049), fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: false, reason: "invalid" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts a successful Siteverify response with the checkout action and hostname", async () => {
    configureTurnstile();
    const fetchImpl = vi.fn(async () =>
      Response.json({ success: true, action: "checkout", hostname: "vistoly.com" }),
    );
    await expect(
      verifyTurnstileToken({
        token: "valid-token",
        ip: "203.0.113.10",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("rejects a token whose action or hostname does not match", async () => {
    configureTurnstile();
    const actionMismatch = vi.fn(async () =>
      Response.json({ success: true, action: "login", hostname: "vistoly.com" }),
    );
    await expect(
      verifyTurnstileToken({ token: "valid-token", fetchImpl: actionMismatch as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: false, reason: "invalid" });

    const hostMismatch = vi.fn(async () =>
      Response.json({ success: true, action: "checkout", hostname: "evil.example" }),
    );
    await expect(
      verifyTurnstileToken({ token: "valid-token", fetchImpl: hostMismatch as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: false, reason: "invalid" });
  });

  it("fails closed when Siteverify is unavailable", async () => {
    configureTurnstile();
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });
    await expect(
      verifyTurnstileToken({ token: "valid-token", fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: false, reason: "unavailable" });
  });

  it("accepts Cloudflare dummy secrets outside production even without action or hostname", async () => {
    process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    delete process.env.VERCEL_ENV;
    const fetchImpl = vi.fn(async () => Response.json({ success: true, hostname: "example.com" }));
    await expect(
      verifyTurnstileToken({
        token: "XXXX.DUMMY.TOKEN.XXXX",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("rejects dummy secrets and dummy tokens in production", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    await expect(verifyTurnstileToken({ token: "XXXX.DUMMY.TOKEN.XXXX" })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("never allows localhost in the production hostname allowlist", () => {
    process.env.VERCEL_ENV = "production";
    process.env.TURNSTILE_HOSTNAMES = "localhost,127.0.0.1,vistoly.com";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    const hosts = expectedTurnstileHostnames();
    expect(hosts.has("vistoly.com")).toBe(true);
    expect(hosts.has("localhost")).toBe(false);
    expect(hosts.has("127.0.0.1")).toBe(false);
  });

  it("allows the production Vercel hostname that serves checkout", async () => {
    configureTurnstile();
    process.env.TURNSTILE_HOSTNAMES = "vistoly.com,www.vistoly.com";
    const hosts = expectedTurnstileHostnames();
    expect(hosts.has("vistoly.vercel.app")).toBe(true);

    const fetchImpl = vi.fn(async () =>
      Response.json({ success: true, action: "checkout", hostname: "vistoly.vercel.app" }),
    );
    await expect(
      verifyTurnstileToken({ token: "valid-token", fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: true });
  });
});
