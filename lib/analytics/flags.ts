export const POSTHOG_INGEST_HOST = "https://us.i.posthog.com";
export const FLAGS_COOKIE = "vistoly_flags";
export const DISTINCT_ID_COOKIE = "vistoly_did";

export type FlagMap = Record<string, string | boolean>;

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
    });
    if (!response.ok) return { checkout_sandbox: true };
    const payload = (await response.json()) as { featureFlags?: FlagMap };
    return { checkout_sandbox: true, ...(payload.featureFlags ?? {}) };
  } catch {
    return { checkout_sandbox: true };
  }
}
