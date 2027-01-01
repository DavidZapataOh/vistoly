import { describe, expect, it } from "vitest";
import { parsePassportVaultPayload } from "@/lib/vault/passport-payload";
import { isAnswerValid } from "@/lib/visa-engine/ds160/validate";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { evaluateDs160Coherence } from "@/lib/visa-engine/coherence-ds160";
import { completeDs160Answers } from "../../helpers/complete-ds160";
import { validateScanPayload } from "@/lib/visa-engine/parse-answers";
import { parseTd3 } from "@/lib/mrz/parse";
import { amountDueNowCop, buildGroupQuote } from "@/lib/payments/orders";
import { DELETE_CONFIRMATION_PHRASE } from "@/lib/vault/passport-payload";
import { isReferralCodeFormat, normalizeReferralCode } from "@/lib/agencies/attribution";
import { commissionCop } from "@/lib/agencies/commission";

function field(id: string) {
  const found = US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === id);
  if (!found) throw new Error(`missing field ${id}`);
  return found;
}

const VALID_PASSPORT = {
  surnames: "Pérez Ñungo",
  givenNames: "María José",
  passportNumber: "AO123456",
  nationality: "COL",
  birthDate: "1990-04-12",
  expiryDate: "2032-04-15",
  sex: "F" as const,
};

describe("customer edge cases for fields, money, and legal copy", () => {
  it("accepts Spanish names with tildes and ñ, and rejects blank or oversized passport fields", () => {
    expect(
      parsePassportVaultPayload({
        source: "manual",
        fields: VALID_PASSPORT,
        checksPassed: true,
      }).ok,
    ).toBe(true);
    expect(
      parsePassportVaultPayload({
        source: "manual",
        fields: { ...VALID_PASSPORT, surnames: "   " },
        checksPassed: true,
      }).ok,
    ).toBe(false);
    expect(
      parsePassportVaultPayload({
        source: "manual",
        fields: { ...VALID_PASSPORT, givenNames: "A".repeat(81) },
        checksPassed: true,
      }).ok,
    ).toBe(false);
    expect(
      parsePassportVaultPayload({
        source: "manual",
        fields: { ...VALID_PASSPORT, passportNumber: "12" },
        checksPassed: true,
      }).ok,
    ).toBe(false);
  });

  it("rejects impossible passport dates and keeps leap-day birth dates when the calendar allows them", () => {
    expect(isAnswerValid(field("birthDate"), "2024-02-29")).toBe(true);
    expect(isAnswerValid(field("birthDate"), "2025-02-29")).toBe(false);
    expect(isAnswerValid(field("birthDate"), "2099-01-01")).toBe(false);
    expect(isAnswerValid(field("surnames"), "O'Connor-Pérez")).toBe(true);
    expect(isAnswerValid(field("email"), "ana+visa@example.com")).toBe(true);
    expect(isAnswerValid(field("email"), "<script>alert(1)</script>@x.com")).toBe(false);
  });

  it("flags an expired passport and a passport that expires within six months of arrival", () => {
    const expired = evaluateDs160Coherence({
      ds160: completeDs160Answers({ passportExpiryDate: "2020-01-01" }),
      today: new Date("2026-12-31T00:00:00.000Z"),
    });
    expect(expired.some((flag) => flag.ruleId === "passport_expired" && flag.severity === "roja")).toBe(true);

    const soon = evaluateDs160Coherence({
      ds160: completeDs160Answers({
        passportExpiryDate: "2027-08-01",
        arrivalDate: "2027-06-01",
        tripEndDate: "2027-06-14",
      }),
      today: new Date("2026-12-31T00:00:00.000Z"),
    });
    expect(soon.some((flag) => flag.ruleId === "passport_expires_within_six_months")).toBe(true);
  });

  it("treats a minor turning 18 as an adult birth date that is still in the past", () => {
    expect(isAnswerValid(field("birthDate"), "2008-12-31")).toBe(true);
    expect(isAnswerValid(field("birthDate"), "2008-12-32")).toBe(false);
  });

  it("rejects scanner payloads with injection strings and unknown enums", () => {
    expect(validateScanPayload({ purpose: "'; drop table travelers;--" }).ok).toBe(false);
    expect(validateScanPayload({ purpose: "<img src=x onerror=alert(1)>" }).ok).toBe(false);
    expect(
      validateScanPayload({
        purpose: "tourism",
        durationDays: 10,
        companion: "solo",
        occupation: "employed",
        tenure: "2y_5y",
        funding: "self",
        ties: ["family"],
        travelHistory: "none",
        visaHistory: "first",
      }).ok,
    ).toBe(true);
  });

  it("keeps the consular fee out of the amount charged now", () => {
    const quote = buildGroupQuote({
      groupId: "g",
      members: [{ isSecondAttempt: false }, { isSecondAttempt: false }],
    });
    expect(amountDueNowCop(quote, "ds160")).toBe(348_000);
    expect(quote.consularFeeUsd).toBe(370);
    expect(amountDueNowCop(quote, "radar")).toBe(100_000);
  });

  it("computes the 20 percent agency commission on the paid service amount", () => {
    expect(commissionCop(199_000, 2000)).toBe(39_800);
    expect(commissionCop(348_000, 2000)).toBe(69_600);
    expect(commissionCop(0, 2000)).toBe(0);
  });

  it("normalizes referral codes and rejects punctuation or oversized values", () => {
    expect(normalizeReferralCode(" andes01 ")).toBe("ANDES01");
    expect(isReferralCodeFormat("ANDES01")).toBe(true);
    expect(isReferralCodeFormat("ab")).toBe(false);
    expect(isReferralCodeFormat("ANDES-01")).toBe(false);
    expect(isReferralCodeFormat("A".repeat(17))).toBe(false);
  });

  it("requires the exact deletion phrase and rejects MRZ check-digit mismatches", () => {
    expect(DELETE_CONFIRMATION_PHRASE).toBe("ELIMINAR MI CUENTA");
    const mismatch = parseTd3(
      ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408122F1204159ZE184226B<<<<<11"],
      new Date("2026-12-18T00:00:00.000Z"),
    );
    expect(mismatch.complete).toBe(false);
    const wrongDate = parseTd3(
      ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408132F1204159ZE184226B<<<<<10"],
      new Date("2026-12-18T00:00:00.000Z"),
    );
    expect(wrongDate.ok).toBe(false);
  });
});
