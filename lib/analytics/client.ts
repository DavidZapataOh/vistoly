"use client";

import { scrubAnalyticsProperties, SESSION_RECORDING_MASK } from "./pii";

const DISTINCT_ID_KEY = "vistoly_did";

export function getBrowserDistinctId(): string {
  const existing = window.localStorage.getItem(DISTINCT_ID_KEY);
  if (existing) return existing;
  const created = crypto.randomUUID();
  window.localStorage.setItem(DISTINCT_ID_KEY, created);
  return created;
}

export function readBootstrappedFlags(): Record<string, string | boolean> {
  const raw = document.cookie
    .split("; ")
    .find((part) => part.startsWith("vistoly_flags="))
    ?.slice("vistoly_flags=".length);
  if (!raw) return {};
  try {
    return JSON.parse(decodeURIComponent(raw)) as Record<string, string | boolean>;
  } catch {
    return {};
  }
}

export async function captureClientEvent(
  event: string,
  properties?: Record<string, unknown>,
): Promise<void> {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;

  await fetch("/ingest/capture/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      event,
      distinct_id: getBrowserDistinctId(),
      properties: {
        ...scrubAnalyticsProperties(properties),
        $lib: "vistoly-web",
        session_recording: SESSION_RECORDING_MASK,
      },
    }),
  });
}
