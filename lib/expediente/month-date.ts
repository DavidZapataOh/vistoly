import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import type { Ds160Answers, Ds160AnswerValue } from "@/lib/visa-engine/ds160/types";

/** People remember the month and the year of these, and no document of theirs shows the day. */
export const MONTH_DATE_FIELDS = new Set(["jobStartDate", "previousJobStart", "previousJobEnd", "schoolStart", "schoolEnd"]);

const START_OF: Record<string, string> = { previousJobEnd: "previousJobStart", schoolEnd: "schoolStart" };
const MONTH_RE = /^\d{4}-\d{2}$/;

/** Saved as 2018-03 when the traveler does not remember the day, so nobody takes a filled day for a remembered one. */
export function isMonthOnly(value: Ds160AnswerValue | undefined): boolean {
  return typeof value === "string" && MONTH_RE.test(value.trim());
}

/** The form has no box for an unknown day, so it gets the first one. */
export function wholeDate(value: Ds160AnswerValue | undefined): string {
  const date = String(value ?? "").trim();
  return MONTH_RE.test(date) ? `${date}-01` : date;
}

/**
 * The date of this answer with its day. Nothing ends before it started, or starts before the person was born, only because
 * the day is missing. The form refuses the date of today for these, so on the first day of a month "this month" becomes yesterday.
 */
export function knownDate(fieldId: string, answers: Ds160Answers): string {
  const date = wholeDate(answers[fieldId]);
  if (!isMonthOnly(answers[fieldId])) return date;
  const earliest = [wholeDate(answers[START_OF[fieldId] ?? ""]), wholeDate(answers.birthDate)];
  const filled = earliest.find((day) => day.slice(0, 7) === date.slice(0, 7)) ?? date;
  return fieldId !== "jobStartDate" && filled === bogotaIsoDate() ? bogotaIsoDate(new Date(Date.now() - 86_400_000)) : filled;
}
