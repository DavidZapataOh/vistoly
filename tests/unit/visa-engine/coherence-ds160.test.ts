import { describe, expect, it } from "vitest";
import { loadNineFamCorpus } from "@/lib/visa-engine/ai-review/corpus";
import { evaluateDs160Coherence } from "@/lib/visa-engine/coherence-ds160";

const TODAY = new Date("2026-12-18T00:00:00.000Z");

describe("deterministic DS-160 coherence rules", () => {
  it("flags an expired passport and a passport that expires before the trip", () => {
    const expired = evaluateDs160Coherence({
      ds160: { passportExpiryDate: "2026-01-01", arrivalDate: "2027-06-01" },
      today: TODAY,
    });
    expect(expired.some((flag) => flag.ruleId === "passport_expired" && flag.severity === "roja")).toBe(true);

    const beforeTrip = evaluateDs160Coherence({
      ds160: { passportExpiryDate: "2027-05-01", arrivalDate: "2027-06-01", tripEndDate: "2027-06-14" },
      today: TODAY,
    });
    expect(beforeTrip.some((flag) => flag.ruleId === "passport_expires_before_trip")).toBe(true);
  });

  it("warns, and does not block, when a Colombian passport expires within six months of arrival", () => {
    const flags = evaluateDs160Coherence({
      ds160: {
        passportExpiryDate: "2027-08-01",
        arrivalDate: "2027-06-01",
        tripEndDate: "2027-06-14",
      },
      today: TODAY,
    });
    const warning = flags.find((flag) => flag.ruleId === "passport_expires_within_six_months");
    expect(warning?.severity).toBe("ambar");
    expect(warning?.detailEs).toContain("Colombia");
    expect(warning?.detailEs).toContain("no bloquea el pago");
    expect(warning?.citation).toContain("CBP");
    expect(flags.some((flag) => flag.severity === "roja" && flag.ruleId.startsWith("passport_"))).toBe(false);
  });

  it("flags chronological inconsistencies", () => {
    const flags = evaluateDs160Coherence({
      ds160: {
        birthDate: "2021-01-01",
        passportIssueDate: "2020-01-01",
        arrivalDate: "2027-06-10",
        tripEndDate: "2027-06-01",
        previousJobStart: "2024-01-01",
        previousJobEnd: "2023-01-01",
      },
      today: TODAY,
    });
    expect(flags.map((flag) => flag.ruleId)).toEqual(
      expect.arrayContaining([
        "birth_after_passport_issue",
        "trip_end_before_start",
        "employment_end_before_start",
      ]),
    );
  });

  it("flags payer, companion, and prior-denial mismatches", () => {
    const flags = evaluateDs160Coherence({
      ds160: {
        payer: "employer",
        travelingWithOthers: "no",
        visaRefused: "no",
        priorRefusalConfirm: "yes",
      },
      scanner: { funding: "self", companion: "family", visaHistory: "refused" },
      group: { memberCount: 3, companionNames: [] },
      today: TODAY,
    });
    expect(flags.map((flag) => flag.ruleId)).toEqual(
      expect.arrayContaining([
        "payer_mismatch_scanner",
        "companions_vs_group_members",
        "prior_denial_scanner_vs_ds160",
        "prior_denial_antecedentes_only",
      ]),
    );
    expect(flags.every((flag) => flag.source === "regla")).toBe(true);
  });

  it("keeps rule citations as verbatim corpus excerpts when present", () => {
    const corpus = loadNineFamCorpus();
    const flags = evaluateDs160Coherence({
      ds160: { payer: "employer", visaRefused: "no", stayLengthDays: 30 },
      scanner: { funding: "self", visaHistory: "refused", durationDays: 10 },
      today: TODAY,
    });
    for (const flag of flags) {
      if (flag.citation) expect(corpus.includes(flag.citation)).toBe(true);
    }
  });
});
