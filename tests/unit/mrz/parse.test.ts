import { describe, expect, it } from "vitest";
import { computeCheckDigit, isValidIsoDate, mrzCharValue, parseMrzDate, verifyCheckDigit } from "@/lib/mrz/icao9303";
import { allChecksPassed, buildTd3Lines, parseTd3 } from "@/lib/mrz/parse";

const ICAO_LINE_1 = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<";
const ICAO_LINE_2 = "L898902C36UTO7408122F1204159ZE184226B<<<<<10";
const NOW = new Date("2026-12-18T00:00:00.000Z");

describe("ICAO 9303 check digits and dates", () => {
  it("computes the official specimen check digits with weights 7-3-1", () => {
    expect(computeCheckDigit("L898902C3")).toBe("6");
    expect(computeCheckDigit("740812")).toBe("2");
    expect(computeCheckDigit("120415")).toBe("9");
    expect(computeCheckDigit("ZE184226B<<<<<")).toBe("1");
    expect(verifyCheckDigit("L898902C3", "6")).toBe(true);
  });

  it("disambiguates birth and expiry centuries against the current date", () => {
    expect(parseMrzDate("740812", "birth", NOW)).toBe("1974-08-12");
    expect(parseMrzDate("120415", "expiry", NOW)).toBe("2012-04-15");
    expect(parseMrzDate("320415", "expiry", NOW)).toBe("2032-04-15");
    expect(parseMrzDate("991332", "birth", NOW)).toBeNull();
    expect(mrzCharValue("")).toBeNull();
    expect(mrzCharValue("?")).toBeNull();
    expect(computeCheckDigit("L898902C?")).toBeNull();
    expect(parseMrzDate("74AB12", "birth", NOW)).toBeNull();
    expect(parseMrzDate("740230", "birth", NOW)).toBeNull();
    expect(parseMrzDate("000101", "expiry", NOW)).toBe("2000-01-01");
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("not-a-date")).toBe(false);
  });
});

describe("TD3 parser", () => {
  it("parses the ICAO 9303 specimen for ERIKSSON ANNA MARIA", () => {
    const result = parseTd3([ICAO_LINE_1, ICAO_LINE_2], NOW);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.fields).toMatchObject({
      documentCode: "P",
      issuingState: "UTO",
      surnames: "ERIKSSON",
      givenNames: "ANNA MARIA",
      passportNumber: "L898902C3",
      nationality: "UTO",
      birthDate: "1974-08-12",
      sex: "F",
      expiryDate: "2012-04-15",
      personalNumber: "ZE184226B",
    });
    expect(result.checks).toEqual({
      passportNumber: true,
      birthDate: true,
      expiryDate: true,
      personalNumber: true,
      composite: true,
    });
  });

  it("rejects a mutated passport check digit", () => {
    const mutated = `${ICAO_LINE_2.slice(0, 9)}0${ICAO_LINE_2.slice(10)}`;
    const result = parseTd3([ICAO_LINE_1, mutated], NOW);
    expect(result.ok).toBe(false);
    expect(result.checks.passportNumber).toBe(false);
    expect(result.errors.join(" ")).toMatch(/check digit/i);
  });

  it("notices a mutated composite check digit, which covers the number nobody is asked for", () => {
    const mutated = `${ICAO_LINE_2.slice(0, 43)}9`;
    const result = parseTd3([ICAO_LINE_1, mutated], NOW);
    expect(result.ok).toBe(true);
    expect(result.complete).toBe(false);
    expect(result.checks.composite).toBe(false);
  });

  it("parses a Colombian COL specimen with valid check digits", () => {
    const [line1, line2] = buildTd3Lines({
      issuingState: "COL",
      surnames: "ERIKSSON",
      givenNames: "ANNA MARIA",
      passportNumber: "L898902C3",
      nationality: "COL",
      birthDateRaw: "740812",
      sex: "F",
      expiryDateRaw: "320415",
      personalNumber: "ZE184226B",
    });
    expect(line1.startsWith("P<COL")).toBe(true);
    expect(line2).toHaveLength(44);
    const result = parseTd3(`${line1}\n${line2}`, NOW);
    expect(result.ok).toBe(true);
    expect(result.fields?.nationality).toBe("COL");
    expect(result.fields?.issuingState).toBe("COL");
    expect(result.fields?.expiryDate).toBe("2032-04-15");
    expect(result.fields?.surnames).toBe("ERIKSSON");
    expect(result.fields?.givenNames).toBe("ANNA MARIA");
  });

  it("normalizes whitespace, filler noise, and safe 0/O OCR swaps", () => {
    const noisy = `
      P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<
      L8989O2C36UTO74O8122F12O4159ZE184226B<<<<<10
    `;
    const result = parseTd3(noisy, NOW);
    expect(result.ok).toBe(true);
    expect(result.fields?.passportNumber).toBe("L898902C3");
    expect(result.fields?.birthDate).toBe("1974-08-12");
    expect(result.fields?.expiryDate).toBe("2012-04-15");
  });

  it("treats filler characters as empty personal-number padding", () => {
    const [line1, line2] = buildTd3Lines({
      issuingState: "COL",
      surnames: "RESTREPO",
      givenNames: "VALENTINA",
      passportNumber: "AX1234567",
      nationality: "COL",
      birthDateRaw: "900101",
      sex: "F",
      expiryDateRaw: "300101",
      personalNumber: "",
    });
    const result = parseTd3([line1, line2], NOW);
    expect(result.ok).toBe(true);
    expect(result.fields?.personalNumber).toBe("");
    expect(result.fields?.givenNames).toBe("VALENTINA");
  });

  it("accepts a filler check digit when the personal number is empty", () => {
    const [line1, line2] = buildTd3Lines({
      issuingState: "COL",
      surnames: "RESTREPO",
      givenNames: "VALENTINA",
      passportNumber: "AX1234567",
      nationality: "COL",
      birthDateRaw: "900101",
      sex: "F",
      expiryDateRaw: "300101",
      personalNumber: "",
    });
    expect(line2.slice(28, 42)).toBe("<<<<<<<<<<<<<<");
    expect(line2.slice(42, 43)).toBe("0");
    const withFillerCheck = `${line2.slice(0, 42)}<${line2.slice(43)}`;
    const result = parseTd3([line1, withFillerCheck], NOW);
    expect(result.ok).toBe(true);
    expect(result.checks?.personalNumber).toBe(true);
    expect(result.checks?.composite).toBe(true);
    expect(result.fields?.personalNumber).toBe("");
    expect(result.fields?.personalNumberCheck).toBe("<");
  });

  it("rejects a passport MRZ with invalid identity fields and an unspecified sex", () => {
    const [line1, line2] = buildTd3Lines({
      issuingState: "COL",
      surnames: "PEREZ",
      givenNames: "ANA",
      passportNumber: "AB1234567",
      nationality: "COL",
      birthDateRaw: "900101",
      sex: "F",
      expiryDateRaw: "300101",
    });
    const broken = parseTd3(
      [`V<${line1.slice(2, 5)}${"<".repeat(39)}`, `${"<".repeat(9)}${line2.slice(9, 20)}Z${line2.slice(21)}`],
      NOW,
    );
    expect(broken.ok).toBe(false);
    expect(broken.errors).toEqual(
      expect.arrayContaining([
        "Document code is not a passport",
        "Surnames are missing",
        "Passport number is missing",
        "Sex field is invalid",
      ]),
    );
    const unspecified = parseTd3([line1, `${line2.slice(0, 20)}X${line2.slice(21)}`], NOW);
    expect(unspecified.fields?.sex).toBe("X");
    expect(allChecksPassed({
      passportNumber: true,
      birthDate: true,
      expiryDate: true,
      personalNumber: true,
      composite: false,
    })).toBe(false);
  });
});
