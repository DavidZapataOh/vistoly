import "server-only";
import { POSTHOG_INGEST_HOST, posthogKey } from "./flags";
import { scrubAnalyticsProperties } from "./pii";

export { bootstrapFlags, DISTINCT_ID_COOKIE, FLAGS_COOKIE } from "./flags";

export async function captureServerEvent(input: {
  event: string;
  distinctId: string;
  properties?: Record<string, unknown>;
}): Promise<void> {
  const key = posthogKey();
  if (!key) return;

  const properties = scrubAnalyticsProperties(input.properties);
  await fetch(`${POSTHOG_INGEST_HOST}/capture/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      event: input.event,
      distinct_id: input.distinctId,
      properties: {
        ...properties,
        $lib: "vistoly-server",
      },
    }),
  });
}
