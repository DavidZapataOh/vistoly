import { describe, expect, it } from "vitest";
import { POSTHOG_REWRITES } from "@/lib/analytics/rewrites";
import { scrubAnalyticsProperties, SESSION_RECORDING_MASK } from "@/lib/analytics/pii";

describe("analytics PII scrubbing", () => {
  it("strips answers, passport data, and personal details", () => {
    const clean = scrubAnalyticsProperties({
      step: "resultado",
      answers: { trip_purpose: "turismo" },
      passport_number: "AO123456",
      email: "laura@correo.com",
      note: "laura@correo.com",
      axis: "coherencia",
    });
    expect(clean).toEqual({ step: "resultado", axis: "coherencia" });
    expect(JSON.stringify(clean)).not.toMatch(/turismo|AO123456|laura@/);
  });

  it("masks session recording inputs by default", () => {
    expect(SESSION_RECORDING_MASK.maskAllInputs).toBe(true);
  });
});

describe("PostHog proxy rewrites", () => {
  it("sends ingest traffic to the US PostHog hosts", () => {
    expect(POSTHOG_REWRITES).toEqual([
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ]);
  });
});
