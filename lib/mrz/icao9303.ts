const CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ<";
const WEIGHTS = [7, 3, 1] as const;

export type DateKind = "birth" | "expiry";

export function mrzCharValue(char: string): number | null {
  if (char.length !== 1) return null;
  if (char === "<") return 0;
  const index = CHARSET.indexOf(char);
  return index === -1 ? null : index;
}

export function computeCheckDigit(input: string): string | null {
  let sum = 0;
  for (let i = 0; i < input.length; i += 1) {
    const value = mrzCharValue(input[i] ?? "");
    if (value === null) return null;
    sum += value * WEIGHTS[i % 3];
  }
  return String(sum % 10);
}

export function verifyCheckDigit(input: string, checkDigit: string): boolean {
  const expected = computeCheckDigit(input);
  return expected !== null && expected === checkDigit;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Convert ICAO YYMMDD to ISO YYYY-MM-DD.
 * Birth dates never fall in the future. Expiry dates may sit in the near past
 * or up to ~20 years ahead, so century is chosen against "now".
 */
export function parseMrzDate(
  yymmdd: string,
  kind: DateKind,
  now: Date = new Date(),
): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const month = Number(yymmdd.slice(2, 4));
  const day = Number(yymmdd.slice(4, 6));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const currentYear = now.getUTCFullYear();
  const currentCentury = Math.floor(currentYear / 100) * 100;
  const candidates =
    kind === "birth"
      ? [currentCentury + yy, currentCentury - 100 + yy]
      : [currentCentury + yy, currentCentury + 100 + yy, currentCentury - 100 + yy];

  for (const year of candidates) {
    if (day > daysInMonth(year, month)) continue;
    const iso = `${year}-${pad2(month)}-${pad2(day)}`;
    const utc = Date.UTC(year, month - 1, day);
    if (kind === "birth") {
      if (utc > now.getTime()) continue;
      if (year < currentYear - 120) continue;
      return iso;
    }
    const min = Date.UTC(currentYear - 20, now.getUTCMonth(), now.getUTCDate());
    const max = Date.UTC(currentYear + 20, now.getUTCMonth(), now.getUTCDate());
    if (utc < min || utc > max) continue;
    return iso;
  }

  // Fall back to a calendar-valid century even if the date is outside the
  // typical window, so a correctly check-digited MRZ still yields ISO dates.
  for (const year of candidates) {
    if (day > daysInMonth(year, month)) continue;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }
  return null;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}
