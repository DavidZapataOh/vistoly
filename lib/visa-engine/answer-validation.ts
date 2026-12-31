import type { Ds160AnswerValue, Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";

/** Stored value for an explicit DS-160 Does Not Apply / Do Not Know choice. */
export const DOES_NOT_APPLY = "does_not_apply";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDoesNotApply(value: Ds160AnswerValue | undefined): boolean {
  return value === DOES_NOT_APPLY;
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

/** True when the stored value is a complete, well-formed answer for this field. */
export function isValidAnswer(field: Ds160Field, value: Ds160AnswerValue | undefined): boolean {
  if (isDoesNotApply(value)) return field.allowsDoesNotApply === true;
  if (field.type === "checkbox") return value === true;
  if (isBlank(value)) return false;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (field.type === "email") return EMAIL_RE.test(text);
  if (field.type === "date") return isRealIsoDate(text);
  if (field.type === "yesno" || field.type === "select") {
    const options = field.options ?? [];
    if (options.length === 0) return text.length > 0;
    return options.some((option) => option.value === text);
  }
  if (typeof field.maxLength === "number" && text.length > field.maxLength) return false;
  return true;
}

export function fieldIssue(field: Ds160Field, value: Ds160AnswerValue | undefined): string | null {
  if (isValidAnswer(field, value)) return null;
  if (field.allowsDoesNotApply && isBlank(value)) return "Completa este dato o elige No aplica.";
  if (field.type === "email" && typeof value === "string" && value.trim()) return "Revisa el correo.";
  if (field.type === "date" && typeof value === "string" && value.trim()) return "Revisa la fecha.";
  if (field.type === "checkbox") return "Marca esta casilla para continuar.";
  if (field.type === "yesno" || field.type === "select") return "Elige una opción.";
  return "Completa este dato.";
}

export function stepIssues(fields: Ds160Field[], answers: Ds160Answers): Array<{ id: string; message: string }> {
  const issues: Array<{ id: string; message: string }> = [];
  for (const field of fields) {
    const mustAnswer = field.required || field.allowsDoesNotApply === true;
    if (!mustAnswer) {
      if (!isBlank(answers[field.id]) && !isValidAnswer(field, answers[field.id])) {
        const message = fieldIssue(field, answers[field.id]);
        if (message) issues.push({ id: field.id, message });
      }
      continue;
    }
    const message = fieldIssue(field, answers[field.id]);
    if (message) issues.push({ id: field.id, message });
  }
  return issues;
}
