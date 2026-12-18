import { describe, expect, it } from "vitest";
import { isScanComplete, parseScanAnswers, validateScanPayload } from "@/lib/visa-engine/parse-answers";

describe("v2 answer parsing", () => {
  it("accepts durationDays and a ties array", () => {
    const parsed = parseScanAnswers({
      purpose: "tourism",
      durationDays: 12,
      ties: ["work", "family"],
    });
    expect(parsed.durationDays).toBe(12);
    expect(parsed.ties).toEqual(["work", "family"]);
  });

  it("drops stale v1 keys without throwing", () => {
    const parsed = parseScanAnswers({
      trip_purpose: "turismo",
      trip_days: "15",
      visa_history: "nunca",
    });
    expect(parsed).toEqual({});
  });

  it("rejects an out-of-range duration and an invalid ties payload", () => {
    expect(validateScanPayload({ durationDays: 120 }).ok).toBe(false);
    expect(validateScanPayload({ ties: "work" }).ok).toBe(false);
    expect(validateScanPayload({ durationDays: 12, ties: ["work"] }).ok).toBe(true);
  });

  it("requires all nine answers before a scan is complete", () => {
    expect(isScanComplete({ purpose: "tourism", durationDays: 12 })).toBe(false);
    expect(
      isScanComplete({
        purpose: "tourism",
        durationDays: 12,
        companion: "solo",
        occupation: "employed",
        tenure: "gt5y",
        funding: "self",
        ties: ["work"],
        travelHistory: "none",
        visaHistory: "first",
      }),
    ).toBe(true);
  });
});
