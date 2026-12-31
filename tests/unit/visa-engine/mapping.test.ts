import { describe, expect, it } from "vitest";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import {
  canMarkDs160Ready,
  computeChapterProgress,
  getMissingRequiredFields,
  prefillFromMrz,
  prefillFromScanner,
} from "@/lib/visa-engine/mapping";
import { completeDs160Answers } from "../../helpers/complete-ds160";

describe("DS-160 mapping", () => {
  it("prefills passport identity fields from MRZ", () => {
    expect(
      prefillFromMrz({
        surnames: "ERIKSSON",
        givenNames: "ANNA MARIA",
        passportNumber: "L898902C3",
        nationality: "COL",
        birthDate: "1974-08-12",
        sex: "F",
        expiryDate: "2032-04-15",
        issuingState: "COL",
      }),
    ).toEqual({
      surnames: "ERIKSSON",
      givenNames: "ANNA MARIA",
      passportNumber: "L898902C3",
      nationality: "COL",
      birthDate: "1974-08-12",
      sex: "F",
      passportExpiryDate: "2032-04-15",
      passportIssueCountry: "COL",
    });
  });

  it("asks for sex when the passport has no M or F, because the DS-160 accepts nothing else", () => {
    expect(prefillFromMrz({ surnames: "ERIKSSON", sex: "X" })).toEqual({ surnames: "ERIKSSON" });
  });

  it("prefills trip, funding, occupation, and visa history from the scanner", () => {
    expect(
      prefillFromScanner({
        purpose: "tourism",
        durationDays: 12,
        companion: "solo",
        occupation: "employed",
        funding: "self",
        visaHistory: "refused",
      }),
    ).toMatchObject({
      tripPurpose: "tourism",
      stayLengthDays: 12,
      travelingWithOthers: "no",
      occupation: "employed",
      payer: "self",
      visaRefused: "yes",
      priorRefusalConfirm: "yes",
    });
  });

  it("hides conditional fields until showIf matches", () => {
    const hidden = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, { hasOtherNationality: "no" });
    expect(hidden.some((field) => field.id === "otherNationality")).toBe(false);

    const visible = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, { hasOtherNationality: "yes" });
    expect(visible.some((field) => field.id === "otherNationality")).toBe(true);
  });

  it("blocks ds160_listo while required visible fields are missing", () => {
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, {})).toBe(false);
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, {}).length).toBeGreaterThan(0);

    const complete = completeDs160Answers();
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, complete)).toEqual([]);
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, complete)).toBe(true);
  });

  it("returns chapter counts only, without answer values", () => {
    const progress = computeChapterProgress(US_B1B2_DS160_SCHEMA, completeDs160Answers());
    expect(progress.chapters_total).toBe(10);
    expect(progress.chapters_done).toBe(10);
    expect(JSON.stringify(progress)).not.toMatch(/ERIKSSON|VALOR|ana@example.com|AO123456/);
    for (const chapter of Object.values(progress.chapters)) {
      expect(chapter).toEqual({ done: expect.any(Number), total: expect.any(Number) });
    }
  });
});
