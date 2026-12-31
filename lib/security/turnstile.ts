import { fetchWithTimeout } from "@/lib/http/timeout";

export const TURNSTILE_CHECKOUT_ACTION = "checkout";
export const TURNSTILE_ACCOUNT_ACTION = "account";
export const TURNSTILE_TOKEN_MAX_LENGTH = 2048;

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const DUMMY_TURNSTILE_SECRETS = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);

function isProductionRuntime(): boolean {
  return process.env.VERCEL_ENV === "production";
}

function isDummyTurnstileSecret(secret: string): boolean {
  return DUMMY_TURNSTILE_SECRETS.has(secret);
}

type SiteverifyPayload = {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
};

export function isTurnstileConfigured(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY?.trim() && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim());
}

export function turnstileSiteKey(): string | null {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  return siteKey ? siteKey : null;
}

function addHostname(hosts: Set<string>, value: string | undefined): void {
  const hostname = value?.trim().toLowerCase();
  if (!hostname) return;
  hosts.add(hostname);
}

function hostnameFromUrl(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function expectedTurnstileHostnames(): Set<string> {
  const hosts = new Set<string>();
  for (const part of (process.env.TURNSTILE_HOSTNAMES ?? "").split(",")) {
    addHostname(hosts, part);
  }
  addHostname(hosts, hostnameFromUrl(process.env.NEXT_PUBLIC_APP_URL) ?? undefined);

  const production =
    process.env.VERCEL_ENV === "production" ||
    (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview" && process.env.VERCEL_ENV !== "development");
  if (production) {
    // Keep this list aligned with the Cloudflare Turnstile widget domains.
    hosts.add("vistoly.com");
    hosts.add("www.vistoly.com");
    hosts.add("vistoly.vercel.app");
  }

  // Production verification must never accept local widget hosts.
  if (process.env.VERCEL_ENV === "production") {
    hosts.delete("localhost");
    hosts.delete("127.0.0.1");
  }

  return hosts;
}

function isDummyOrBypassToken(token: string): boolean {
  return token === "XXXX.DUMMY.TOKEN.XXXX";
}

export async function verifyTurnstileToken(input: {
  token: unknown;
  ip?: string | null;
  expectedAction?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true } | { ok: false; reason: "missing" | "invalid" | "unavailable" }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    // Turnstile stays inactive until the owner sets the secret.
    return { ok: true };
  }
  if (isProductionRuntime() && isDummyTurnstileSecret(secret)) {
    return { ok: false, reason: "invalid" };
  }

  if (typeof input.token !== "string") {
    return { ok: false, reason: "missing" };
  }
  const token = input.token.trim();
  if (!token) {
    return { ok: false, reason: "missing" };
  }
  if (token.length > TURNSTILE_TOKEN_MAX_LENGTH) {
    return { ok: false, reason: "invalid" };
  }
  if (isProductionRuntime() && isDummyOrBypassToken(token)) {
    return { ok: false, reason: "invalid" };
  }

  const expectedAction = (input.expectedAction ?? TURNSTILE_CHECKOUT_ACTION).trim();
  const expectedHostnames = expectedTurnstileHostnames();
  const dummySecret = isDummyTurnstileSecret(secret);
  if (!dummySecret && (!expectedAction || expectedHostnames.size === 0)) {
    return { ok: false, reason: "invalid" };
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: token,
    });
    const remoteIp = input.ip?.trim();
    if (remoteIp && remoteIp !== "unknown") body.set("remoteip", remoteIp);

    const response = await fetchWithTimeout(
      SITEVERIFY_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      10_000,
      input.fetchImpl ?? fetch,
    );
    if (!response.ok) {
      return { ok: false, reason: "unavailable" };
    }

    const payload = (await response.json()) as SiteverifyPayload;
    if (payload.success !== true) {
      return { ok: false, reason: "invalid" };
    }
    // Cloudflare dummy secrets omit action and always report hostname example.com.
    if (!dummySecret) {
      if (payload.action !== expectedAction) {
        return { ok: false, reason: "invalid" };
      }
      const hostname = payload.hostname?.trim().toLowerCase() ?? "";
      if (!hostname || !expectedHostnames.has(hostname)) {
        return { ok: false, reason: "invalid" };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
