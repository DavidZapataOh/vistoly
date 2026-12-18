export const POSTHOG_INGEST_HOST = "https://us.i.posthog.com";
export const FLAGS_COOKIE = "vistoly_flags";
export const DISTINCT_ID_COOKIE = "vistoly_did";

export type FlagMap = Record<string, string | boolean>;

const DEFAULT_FLAGS: FlagMap = { checkout_sandbox: true };

export function sanitizeFlags(value: unknown): FlagMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_FLAGS };
  }
  const flags: FlagMap = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "boolean" || typeof entry === "string") {
      flags[key] = entry;
    }
  }
  if (typeof flags.checkout_sandbox !== "boolean") {
    flags.checkout_sandbox = true;
  }
  return flags;
}

export function flagsFromHeader(raw: string | null | undefined): FlagMap {
  if (!raw) return { ...DEFAULT_FLAGS };
  try {
    return sanitizeFlags(JSON.parse(decodeURIComponent(raw)));
  } catch {
    return { ...DEFAULT_FLAGS };
  }
}

export function serializeFlagsForScript(flags: FlagMap): string {
  const json = JSON.stringify(sanitizeFlags(flags))
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `window.__VISTOLY_FLAGS__=${json};`;
}

export function posthogKey(): string | null {
  return process.env.NEXT_PUBLIC_POSTHOG_KEY || process.env.POSTHOG_KEY || null;
}

export async function bootstrapFlags(distinctId: string): Promise<FlagMap> {
  const key = posthogKey();
  if (!key) {
    return { checkout_sandbox: true };
  }

  try {
    const response = await fetch(`${POSTHOG_INGEST_HOST}/decide?v=3`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: key, distinct_id: distinctId }),
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return { checkout_sandbox: true };
    const payload = (await response.json()) as { featureFlags?: unknown };
    return sanitizeFlags({ checkout_sandbox: true, ...(payload.featureFlags && typeof payload.featureFlags === "object" ? payload.featureFlags : {}) });
  } catch {
    return { checkout_sandbox: true };
  }
}
