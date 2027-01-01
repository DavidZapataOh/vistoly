import type { Ds160AnswerValue, Ds160Field } from "./types";

export const DOES_NOT_APPLY = "DOES_NOT_APPLY";
export const DO_NOT_KNOW = "DO_NOT_KNOW";

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const PHONE_RE = /^\+?[0-9][0-9\s().-]{5,18}[0-9]$/;
const PASSPORT_RE = /^[A-Z0-9]{5,15}$/i;
const NATIONAL_ID_RE = /^[0-9A-Z.-]{5,20}$/i;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDoesNotApplyValue(value: Ds160AnswerValue | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "_");
  return normalized === DOES_NOT_APPLY || normalized === "NO_APLICA" || normalized === "N/A";
}

export function isDoNotKnowValue(value: Ds160AnswerValue | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "_");
  return normalized === DO_NOT_KNOW || normalized === "NO_LO_SE" || normalized === "NO_LO_SÉ";
}

function isBlank(value: Ds160AnswerValue | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "boolean") return value !== true;
  if (typeof value === "number") return !Number.isFinite(value);
  return value.trim().length === 0;
}

function isRealIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function optionValues(field: Ds160Field): Set<string> {
  return new Set((field.options ?? []).map((option) => option.value));
}

export function isAnswerValid(field: Ds160Field, value: Ds160AnswerValue | undefined): boolean {
  if (field.doesNotApply && isDoesNotApplyValue(value)) return true;
  if (field.doesNotKnow && (isDoNotKnowValue(value) || isDoesNotApplyValue(value))) return true;
  if (isBlank(value)) return false;

  if (field.type === "checkbox") return value === true;

  if (field.type === "yesno" || field.type === "select") {
    return typeof value === "string" && optionValues(field).has(value);
  }

  if (field.type === "number") {
    const numeric = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (!Number.isFinite(numeric)) return false;
    if (field.id === "stayLengthDays" || field.id === "lastStayDays") {
      return Number.isInteger(numeric) && numeric >= 1 && numeric <= 3650;
    }
    if (field.id === "monthlyIncome") return numeric >= 0 && numeric <= 1_000_000_000;
    return true;
  }

  if (typeof value !== "string" && typeof value !== "number") return false;
  const text = String(value).trim();
  if (typeof field.maxLength === "number" && field.maxLength > 0 && text.length > field.maxLength) {
    return false;
  }

  if (field.type === "date") {
    if (!isRealIsoDate(text)) return false;
    if (field.id === "birthDate" || field.id === "passportIssueDate" || field.id === "visaIssueDate" || field.id === "jobStartDate" || field.id === "previousJobEnd") {
      return text <= new Date().toISOString().slice(0, 10);
    }
    return true;
  }

  if (field.type === "email") return EMAIL_RE.test(text) && text.length <= 120;
  if (field.type === "tel") return PHONE_RE.test(text);

  if (field.id === "passportNumber") return PASSPORT_RE.test(text);
  if (field.id === "nationalId") return NATIONAL_ID_RE.test(text);

  return text.length > 0;
}

/**
 * CEAC accepts "Does Not Apply" or "Do Not Know" on some optional fields, but it never accepts them blank.
 * Fields marked blankDoesNotApply may stay blank here, because their blank is written as "Does Not Apply".
 * The wizard, progress, checkout gate, and signing gate all share this rule.
 */
export function mustAnswerField(field: Ds160Field): boolean {
  if (field.blankDoesNotApply) return field.required;
  return field.required || field.doesNotApply === true || field.doesNotKnow === true;
}

export function isAnswerComplete(field: Ds160Field, value: Ds160AnswerValue | undefined): boolean {
  if (!mustAnswerField(field) && isBlank(value)) return true;
  return isAnswerValid(field, value);
}
