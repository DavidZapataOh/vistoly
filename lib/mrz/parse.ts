import COUNTRIES from "@/lib/geo/countries.json";
import {
  computeCheckDigit,
  parseMrzDate,
  verifyCheckDigit,
} from "@/lib/mrz/icao9303";

export const TD3_LINE_LENGTH = 44;

export type MrzSex = "M" | "F" | "X";

export interface Td3Fields {
  documentCode: string;
  issuingState: string;
  surnames: string;
  givenNames: string;
  passportNumber: string;
  passportNumberCheck: string;
  nationality: string;
  birthDate: string;
  birthDateRaw: string;
  birthDateCheck: string;
  sex: MrzSex | "";
  expiryDate: string;
  expiryDateRaw: string;
  expiryDateCheck: string;
  personalNumber: string;
  personalNumberCheck: string;
  compositeCheck: string;
}

export interface Td3Checks {
  passportNumber: boolean;
  birthDate: boolean;
  expiryDate: boolean;
  personalNumber: boolean;
  composite: boolean;
}

export interface Td3ParseResult {
  ok: boolean;
  fields: Td3Fields | null;
  checks: Td3Checks;
  errors: string[];
  lines: [string, string] | null;
}

const EMPTY_CHECKS: Td3Checks = {
  passportNumber: false,
  birthDate: false,
  expiryDate: false,
  personalNumber: false,
  composite: false,
};

const LETTER_FROM_DIGIT: Record<string, string> = {
  "0": "O",
  "1": "I",
  "2": "Z",
  "5": "S",
  "8": "B",
};

const DIGIT_FROM_LETTER: Record<string, string> = {
  O: "0",
  Q: "0",
  D: "0",
  I: "1",
  L: "1",
  Z: "2",
  S: "5",
  B: "8",
  G: "6",
};

function failed(errors: string[], lines: [string, string] | null = null): Td3ParseResult {
  return { ok: false, fields: null, checks: { ...EMPTY_CHECKS }, errors, lines };
}

function stripFillers(value: string): string {
  return value.replace(/</g, " ").replace(/\s+/g, " ").trim();
}

function coerceLetters(value: string): string {
  return value
    .split("")
    .map((char) => LETTER_FROM_DIGIT[char] ?? char)
    .join("");
}

function coerceDigits(value: string): string {
  return value
    .split("")
    .map((char) => DIGIT_FROM_LETTER[char] ?? char)
    .join("");
}

/** Codes a passport can carry, with the specimen country of the standard and the ones for refugees and Germany. */
const COUNTRY_CODES = new Set([...COUNTRIES.map(([code]) => code!), "UTO", "D<<", "XXA", "XXB", "XXC", "XXX", "UNO", "UNA", "EUE", "RKS"]);
const LOOKALIKES = ["OCDQGU", "ILTJ1", "EFB", "PRB", "MNH", "VYUW", "SBZ", "KXH"];

export function isCountryCode(code: string): boolean {
  return COUNTRY_CODES.has(code.padEnd(3, "<"));
}

/** No check digit covers the countries, so a code that does not exist is matched to one that looks like it. */
function fixCountry(code: string, other: string): string {
  if (COUNTRY_CODES.has(code)) return code;
  const looksLike = (valid: string) =>
    [...valid].every((char, index) => char === code[index] || LOOKALIKES.some((group) => group.includes(char) && group.includes(code[index]!)));
  const matches = [...COUNTRY_CODES].filter(looksLike);
  // Most people travel with the passport of their own country, so that one wins among several.
  if (matches.includes(other)) return other;
  return matches.length === 1 ? matches[0]! : code;
}

/**
 * OCR confuses O and 0 most often. Colombian numbers start with two letters (AO123456), so a zero
 * may become O only there. A change is kept only when it is the single one that matches the check digit.
 */
function fixPassportNumber(value: string, checkDigit: string): string {
  if (verifyCheckDigit(value, checkDigit)) return value;
  const options = [...value].map((char, index) => {
    if (char === "O") return ["O", "0"];
    return char === "0" && index < 2 ? ["0", "O"] : [char];
  });
  const matches = options
    .reduce<string[]>((heads, chars) => heads.flatMap((head) => chars.map((char) => head + char)), [""])
    .filter((candidate) => verifyCheckDigit(candidate, checkDigit));
  return matches.length === 1 ? matches[0]! : value;
}

export function normalizeMrzLine(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s|]/g, "")
    .replace(/[«‹]/g, "<")
    .replace(/[^A-Z0-9<]/g, "");
}

export function extractTd3Lines(input: string | string[]): [string, string] | null {
  const chunks = (Array.isArray(input) ? input : input.split(/\r?\n/))
    .map(normalizeMrzLine)
    .filter((line) => line.length > 0);

  const candidates = chunks
    .map((line) => (line.length > TD3_LINE_LENGTH ? line.slice(0, TD3_LINE_LENGTH) : line))
    .filter((line) => line.length >= 30);

  if (candidates.length >= 2) {
    const line1 = padLine(candidates[candidates.length - 2] ?? "");
    const line2 = padLine(candidates[candidates.length - 1] ?? "");
    return [line1, line2];
  }

  const joined = normalizeMrzLine(Array.isArray(input) ? input.join("") : input);
  if (joined.length >= TD3_LINE_LENGTH * 2) {
    return [joined.slice(0, TD3_LINE_LENGTH), joined.slice(TD3_LINE_LENGTH, TD3_LINE_LENGTH * 2)];
  }
  return null;
}

function padLine(line: string): string {
  if (line.length >= TD3_LINE_LENGTH) return line.slice(0, TD3_LINE_LENGTH);
  return line.padEnd(TD3_LINE_LENGTH, "<");
}

function parseSex(raw: string): MrzSex | "" {
  if (raw === "M" || raw === "F") return raw;
  if (raw === "<" || raw === "X") return "X";
  return "";
}

function verifyPersonalNumberCheck(personalField: string, checkDigit: string): boolean {
  // ICAO 9303 TD3: when the optional personal-number field is empty, the
  // check digit may be either "0" or the filler "<". "<" has value 0.
  if (/^<+$/.test(personalField) && (checkDigit === "<" || checkDigit === "0")) {
    return true;
  }
  return verifyCheckDigit(personalField, checkDigit);
}

function applySafeOcrFixes(line1: string, line2: string): [string, string] {
  const documentCode = coerceLetters(line1.slice(0, 2));
  const readState = coerceLetters(line1.slice(2, 5));
  const readNationality = coerceLetters(line2.slice(10, 13));
  const issuingState = fixCountry(readState, readNationality);
  const names = line1.slice(5);

  const rawPassport = line2.slice(0, 9);
  const passportCheck = coerceDigits(line2.slice(9, 10));
  const passportNumber = fixPassportNumber(rawPassport, passportCheck);
  const nationality = fixCountry(readNationality, issuingState);
  const birth = coerceDigits(line2.slice(13, 19));
  const birthCheck = coerceDigits(line2.slice(19, 20));
  const sex = line2.slice(20, 21);
  const expiry = coerceDigits(line2.slice(21, 27));
  const expiryCheck = coerceDigits(line2.slice(27, 28));
  const personal = line2.slice(28, 42);
  const personalCheck = coerceDigits(line2.slice(42, 43));
  const composite = coerceDigits(line2.slice(43, 44));

  return [
    `${documentCode}${issuingState}${names}`.padEnd(TD3_LINE_LENGTH, "<").slice(0, TD3_LINE_LENGTH),
    `${passportNumber}${passportCheck}${nationality}${birth}${birthCheck}${sex}${expiry}${expiryCheck}${personal}${personalCheck}${composite}`,
  ];
}

/** The reader sometimes sees one letter twice ("O0"). Each pair is joined, and only the check digits decide. */
function withoutRepeat(input: string | string[]): string[][] {
  const lines = (Array.isArray(input) ? input : input.split(/\r?\n/)).map(normalizeMrzLine).filter((line) => line.length >= 30);
  const line2 = lines.at(-1) ?? "";
  if (lines.length < 2 || line2.length !== TD3_LINE_LENGTH + 1) return [];
  const same = (char: string | undefined) => (char === "O" ? "0" : char);
  return [...line2].flatMap((char, index) =>
    index > 0 && same(char) === same(line2[index - 1])
      ? [index - 1, index].map((drop) => [lines.at(-2)!, line2.slice(0, drop) + line2.slice(drop + 1)])
      : [],
  );
}

export function parseTd3(input: string | string[], now: Date = new Date()): Td3ParseResult {
  const result = parseLines(input, now);
  if (result.ok) return result;
  for (const lines of withoutRepeat(input)) {
    const repaired = parseLines(lines, now);
    if (repaired.ok) return repaired;
  }
  return result;
}

function parseLines(input: string | string[], now: Date): Td3ParseResult {
  const extracted = extractTd3Lines(input);
  if (!extracted) {
    return failed(["MRZ must contain two TD3 lines of 44 characters"]);
  }

  const [rawLine1, rawLine2] = extracted;
  if (rawLine1.length !== TD3_LINE_LENGTH || rawLine2.length !== TD3_LINE_LENGTH) {
    return failed(["Each TD3 line must be 44 characters"], extracted);
  }

  const [line1, line2] = applySafeOcrFixes(rawLine1, rawLine2);
  const errors: string[] = [];

  const documentCode = stripFillers(line1.slice(0, 2));
  const issuingState = line1.slice(2, 5);
  const nameField = line1.slice(5);
  const [surnamePart, givenPart = ""] = nameField.split("<<");
  const surnames = stripFillers(surnamePart ?? "");
  const givenNames = stripFillers(givenPart);

  const passportNumber = stripFillers(line2.slice(0, 9));
  const passportNumberCheck = line2.slice(9, 10);
  const nationality = line2.slice(10, 13);
  const birthDateRaw = line2.slice(13, 19);
  const birthDateCheck = line2.slice(19, 20);
  const sex = parseSex(line2.slice(20, 21));
  const expiryDateRaw = line2.slice(21, 27);
  const expiryDateCheck = line2.slice(27, 28);
  const personalNumber = stripFillers(line2.slice(28, 42));
  const personalNumberCheck = line2.slice(42, 43);
  const compositeCheck = line2.slice(43, 44);

  if (!documentCode.startsWith("P")) {
    errors.push("Document code is not a passport");
  }
  if (!/^[A-Z<]{3}$/.test(issuingState) || issuingState === "<<<") {
    errors.push("Issuing state is invalid");
  }
  if (!surnames) {
    errors.push("Surnames are missing");
  }
  if (!passportNumber) {
    errors.push("Passport number is missing");
  }
  if (!/^[A-Z<]{3}$/.test(nationality)) {
    errors.push("Nationality is invalid");
  }
  if (!sex) {
    errors.push("Sex field is invalid");
  }

  const birthDate = parseMrzDate(birthDateRaw, "birth", now);
  const expiryDate = parseMrzDate(expiryDateRaw, "expiry", now);
  if (!birthDate) errors.push("Birth date is invalid");
  if (!expiryDate) errors.push("Expiry date is invalid");

  const checks: Td3Checks = {
    passportNumber: verifyCheckDigit(line2.slice(0, 9), passportNumberCheck),
    birthDate: verifyCheckDigit(birthDateRaw, birthDateCheck),
    expiryDate: verifyCheckDigit(expiryDateRaw, expiryDateCheck),
    personalNumber: verifyPersonalNumberCheck(line2.slice(28, 42), personalNumberCheck),
    composite: verifyCheckDigit(
      `${line2.slice(0, 10)}${line2.slice(13, 20)}${line2.slice(21, 43)}`,
      compositeCheck,
    ),
  };

  if (!checks.passportNumber) errors.push("Passport number check digit failed");
  if (!checks.birthDate) errors.push("Birth date check digit failed");
  if (!checks.expiryDate) errors.push("Expiry date check digit failed");
  if (!checks.personalNumber) errors.push("Personal number check digit failed");
  if (!checks.composite) errors.push("Composite check digit failed");

  const fields: Td3Fields = {
    documentCode,
    issuingState: stripFillers(issuingState),
    surnames,
    givenNames,
    passportNumber,
    passportNumberCheck,
    nationality: stripFillers(nationality),
    birthDate: birthDate ?? "",
    birthDateRaw,
    birthDateCheck,
    sex,
    expiryDate: expiryDate ?? "",
    expiryDateRaw,
    expiryDateCheck,
    personalNumber,
    personalNumberCheck,
    compositeCheck,
  };

  return {
    ok: errors.length === 0,
    fields,
    checks,
    errors,
    lines: [line1, line2],
  };
}

export function allChecksPassed(checks: Td3Checks): boolean {
  return (
    checks.passportNumber &&
    checks.birthDate &&
    checks.expiryDate &&
    checks.personalNumber &&
    checks.composite
  );
}

export function buildTd3Lines(input: {
  documentCode?: string;
  issuingState: string;
  surnames: string;
  givenNames: string;
  passportNumber: string;
  nationality: string;
  birthDateRaw: string;
  sex: string;
  expiryDateRaw: string;
  personalNumber?: string;
}): [string, string] {
  const documentCode = (input.documentCode ?? "P<").padEnd(2, "<").slice(0, 2);
  const issuingState = input.issuingState.toUpperCase().padEnd(3, "<").slice(0, 3);
  const surname = input.surnames.toUpperCase().replace(/\s+/g, "<");
  const given = input.givenNames.toUpperCase().replace(/\s+/g, "<");
  const names = `${surname}<<${given}`.padEnd(39, "<").slice(0, 39);
  const line1 = `${documentCode}${issuingState}${names}`;

  const passportNumber = input.passportNumber.toUpperCase().padEnd(9, "<").slice(0, 9);
  const passportCheck = computeCheckDigit(passportNumber) ?? "0";
  const nationality = input.nationality.toUpperCase().padEnd(3, "<").slice(0, 3);
  const birthCheck = computeCheckDigit(input.birthDateRaw) ?? "0";
  const sex = (input.sex || "<").slice(0, 1);
  const expiryCheck = computeCheckDigit(input.expiryDateRaw) ?? "0";
  const personal = (input.personalNumber ?? "").toUpperCase().padEnd(14, "<").slice(0, 14);
  const personalCheck = computeCheckDigit(personal) ?? "0";
  const compositeSource = `${passportNumber}${passportCheck}${input.birthDateRaw}${birthCheck}${input.expiryDateRaw}${expiryCheck}${personal}${personalCheck}`;
  const composite = computeCheckDigit(compositeSource) ?? "0";
  const line2 = `${passportNumber}${passportCheck}${nationality}${input.birthDateRaw}${birthCheck}${sex}${input.expiryDateRaw}${expiryCheck}${personal}${personalCheck}${composite}`;
  return [line1, line2];
}
