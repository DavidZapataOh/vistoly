import { scrubError, scrubObject } from "@/lib/observability/scrub";

type SentryDsn = {
  publicKey: string;
  host: string;
  projectId: string;
};

function parseDsn(raw: string | undefined): SentryDsn | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const projectId = url.pathname.replace(/^\//, "");
    if (!url.username || !url.host || !projectId) return null;
    return { publicKey: url.username, host: url.host, projectId };
  } catch {
    return null;
  }
}

export function isSentryConfigured(): boolean {
  return parseDsn(process.env.SENTRY_DSN) !== null;
}

export async function captureServerException(
  error: unknown,
  extra?: Record<string, unknown>,
): Promise<void> {
  const dsn = parseDsn(process.env.SENTRY_DSN);
  const payload = scrubError(error, extra);
  console.error(
    JSON.stringify({
      source: "vistoly-observability",
      kind: "error",
      sentry: Boolean(dsn),
      ...payload,
    }),
  );
  if (!dsn) return;

  const event = {
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: new Date().toISOString(),
    platform: "node",
    level: "error",
    server_name: "vistoly",
    exception: {
      values: [
        {
          type: typeof payload.name === "string" ? payload.name : "Error",
          value: typeof payload.message === "string" ? payload.message : "error",
        },
      ],
    },
    extra: scrubObject(extra ?? {}),
  };

  try {
    await fetch(`https://${dsn.host}/api/${dsn.projectId}/store/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=vistoly/1.0`,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // Monitoring must never break the request path.
  }
}
