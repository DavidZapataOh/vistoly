import { scrubError, scrubObject, scrubString, scrubUrl } from "@/lib/observability/scrub";

type SentryDsn = {
  publicKey: string;
  host: string;
  projectId: string;
};

type StackFrame = {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};

function parseDsn(raw: string | undefined): SentryDsn | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const projectId = url.pathname.replace(/^\//, "").split("/")[0] ?? "";
    if (!url.username || !url.host || !projectId || !/^\d+$/.test(projectId)) return null;
    return { publicKey: url.username, host: url.host, projectId };
  } catch {
    return null;
  }
}

export function isSentryConfigured(): boolean {
  return parseDsn(process.env.SENTRY_DSN) !== null;
}

function sentryEnvironment(): string {
  return process.env.VERCEL_ENV || process.env.NODE_ENV || "development";
}

function stackFrames(stack: unknown): StackFrame[] {
  if (typeof stack !== "string" || !stack.trim()) return [];
  const frames: StackFrame[] = [];
  for (const line of stack.split("\n")) {
    const withFn = line.match(/at\s+(.+?)\s+\((.+):(\d+):(\d+)\)/);
    const bare = line.match(/at\s+(.+):(\d+):(\d+)/);
    const match = withFn ?? bare;
    if (!match) continue;
    if (withFn) {
      frames.push({
        function: scrubString(withFn[1] ?? ""),
        filename: scrubString(withFn[2] ?? ""),
        lineno: Number(withFn[3]),
        colno: Number(withFn[4]),
        in_app: !(withFn[2] ?? "").includes("node_modules"),
      });
    } else if (bare) {
      frames.push({
        filename: scrubString(bare[1] ?? ""),
        lineno: Number(bare[2]),
        colno: Number(bare[3]),
        in_app: !(bare[1] ?? "").includes("node_modules"),
      });
    }
  }
  return frames.reverse();
}

export function buildSentryEvent(error: unknown, extra?: Record<string, unknown>): Record<string, unknown> {
  const payload = scrubError(error, extra);
  const message = typeof payload.message === "string" ? payload.message : "error";
  const name = typeof payload.name === "string" ? payload.name : "Error";
  const frames = stackFrames(payload.stack);
  const eventId = crypto.randomUUID().replace(/-/g, "");
  return {
    event_id: eventId,
    timestamp: new Date().toISOString(),
    platform: "node",
    level: "error",
    environment: sentryEnvironment(),
    server_name: "vistoly",
    logger: "vistoly.server",
    exception: {
      values: [
        {
          type: name,
          value: message,
          stacktrace: frames.length > 0 ? { frames } : undefined,
        },
      ],
    },
    extra: scrubObject(extra ?? {}),
    tags: scrubObject({
      route: typeof extra?.route === "string" ? extra.route : undefined,
    }),
    fingerprint: typeof extra?.fingerprint === "string" ? [extra.fingerprint] : undefined,
  };
}

export async function captureServerException(
  error: unknown,
  extra?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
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

  const event = buildSentryEvent(error, extra);
  const eventId = typeof event.event_id === "string" ? event.event_id : crypto.randomUUID().replace(/-/g, "");
  const envelope = [
    JSON.stringify({
      event_id: eventId,
      sent_at: new Date().toISOString(),
      dsn: `https://${dsn.publicKey}@${dsn.host}/${dsn.projectId}`,
    }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");

  try {
    const response = await fetchImpl(`https://${dsn.host}/api/${dsn.projectId}/envelope/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=vistoly/1.0`,
      },
      body: envelope,
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      console.error(
        JSON.stringify({
          source: "vistoly-observability",
          kind: "sentry_rejected",
          status: response.status,
        }),
      );
    }
  } catch {
    // Monitoring must never break the request path.
  }
}

export async function captureRequestError(input: {
  error: unknown;
  path?: string;
  method?: string;
  routePath?: string;
  routeType?: string;
}): Promise<void> {
  await captureServerException(input.error, {
    route: input.routePath ? scrubString(input.routePath) : "request",
    method: input.method ? scrubString(input.method) : undefined,
    path: input.path ? scrubUrl(input.path) : undefined,
    routeType: input.routeType ? scrubString(input.routeType) : undefined,
  });
}
