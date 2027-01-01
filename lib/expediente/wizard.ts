import { hiddenFamilyFields } from "@/lib/expediente/family";
import {
  impliedAnswers,
  proposedIssueDate,
  screensForChapter,
  SOCIAL_FIELD_IDS,
  socialMediaAnswer,
  type DossierScreen,
} from "@/lib/expediente/screens";
import { hiddenTripFields, withTripAnswers } from "@/lib/expediente/trip";
import { boxFor, boxText } from "@/lib/ds160/limits";
import { formatCeacText } from "@/lib/ds160/format";
import { datesAgainstBirth, hiddenWorkFields, reversedDates, withOtherPreviousPlaces, withPreviousPlace, withWorkAnswers } from "@/lib/expediente/work";
import { isDoesNotApply, stepIssues } from "@/lib/visa-engine/answer-validation";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";

export type WizardStep = { screen: DossierScreen; fields: Ds160Field[] };

/** Screens with something to answer, in order. */
export function wizardSteps(chapterId: string, fields: Ds160Field[]): WizardStep[] {
  return screensForChapter(chapterId)
    .map((screen) => ({ screen, fields: screen.fields.flatMap((id) => fields.filter((field) => field.id === id)) }))
    .filter((step) => step.fields.length > 0);
}

/** Everything that follows from a change in another answer. */
function withDerivedAnswers(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  return withOtherPreviousPlaces(answers, withPreviousPlace(answers, withWorkAnswers(answers, withTripAnswers(answers, change))));
}

function withSocialAnswer(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  if (change.usesSocialMedia === "no") {
    return { ...change, ...Object.fromEntries(SOCIAL_FIELD_IDS.map((id) => [id, ""])) };
  }
  if (!SOCIAL_FIELD_IDS.some((id) => id in change)) return change;
  return { ...change, usesSocialMedia: socialMediaAnswer({ ...answers, ...change }) };
}

/** What a change on screen saves. */
export function changePatch(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  return withDerivedAnswers(answers, withSocialAnswer(answers, change));
}

/** Answers as they will be saved: unchecked boxes become "no" and the issue date uses the proposal. */
export function screenAnswers(screen: DossierScreen, fields: Ds160Field[], answers: Ds160Answers): Ds160Answers {
  const patch = impliedAnswers(screen, fields, answers);
  if (screen.id === "us-history" && !answers.beenToUs && answers.hadUsVisa === "no") patch.beenToUs = "no";
  const issueDate = screen.id === "passport" ? proposedIssueDate(answers) : null;
  if (issueDate) patch.passportIssueDate = issueDate;
  return Object.keys(patch).length > 0 ? { ...answers, ...withDerivedAnswers(answers, patch) } : answers;
}

const DATES_IN_ORDER = [
  ["marriageDate", "marriageEndDate", "Esta fecha debe ser después del matrimonio."],
  ["passportIssueDate", "passportExpiryDate", "El vencimiento debe ser después de la expedición."],
] as const;

/** These answers hold a person, or a company or hotel: only the second have numbers, and each box has its own room. */
function sharedNames(fields: Ds160Field[], answers: Ds160Answers): Array<{ id: string; message: string }> {
  return fields.flatMap(({ id }) => {
    if (!["payerName", "usContactName", "stayName"].includes(id) || isDoesNotApply(answers[id])) return [];
    const name = String(answers[id] ?? "");
    const organization = id === "stayName" ? answers.stayType === "hotel" : boxFor(id, answers) !== id;
    if (organization) return boxText("employerName", name).length > 75 ? [{ id, message: "En el DS-160 caben 75 letras. Escríbelo más corto." }] : [];
    return /\d/.test(name) || !/[A-Z]/.test(formatCeacText(name)) ? [{ id, message: "Escribe solo el nombre, sin números." }] : [];
  });
}

/** What keeps the traveler on this screen. */
export function screenIssues(fields: Ds160Field[], answers: Ds160Answers): Array<{ id: string; message: string }> {
  const issues = stepIssues(fields, answers);
  const impossible = datesAgainstBirth(answers)
    .filter((id) => fields.some((field) => field.id === id))
    .map((id) => ({ id, message: /^(father|mother)/.test(id) ? "Esta fecha es después de que naciste." : "Esta fecha es de antes de que nacieras." }));
  for (const issue of [...impossible, ...sharedNames(fields, answers)]) {
    if (!issues.some((item) => item.id === issue.id)) issues.push(issue);
  }
  if (fields.some((item) => item.id === "arrivalDate") && !issues.some((issue) => issue.id === "arrivalDate")) {
    // The traveler's day can be behind the server's, so yesterday still passes.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    if (String(answers.arrivalDate) < yesterday) issues.push({ id: "arrivalDate", message: "La fecha de ida ya pasó." });
  }
  if (answers.specificPlans === "yes" && fields.some((item) => item.id === "tripEndDate") && issues.length === 0) {
    if (String(answers.tripEndDate) <= String(answers.arrivalDate)) {
      issues.push({ id: "tripEndDate", message: "El regreso debe ser después de la ida." });
    }
  }
  for (const [startId, endId, message] of DATES_IN_ORDER) {
    if (issues.length > 0 || !fields.some((item) => item.id === endId)) continue;
    const start = String(answers[startId] ?? "");
    const end = String(answers[endId] ?? "");
    if (start && end && end < start) issues.push({ id: endId, message });
  }
  if (issues.length === 0) {
    for (const id of reversedDates(answers)) {
      if (fields.some((item) => item.id === id)) {
        issues.push({ id, message: "Esta fecha debe ser después de la fecha en que empezaste." });
      }
    }
  }
  return issues;
}

export function hiddenScreenFields(screenId: string, answers: Ds160Answers): Set<string> {
  return new Set([
    ...hiddenTripFields(screenId, answers),
    ...hiddenFamilyFields(screenId, answers),
    ...hiddenWorkFields(screenId, answers),
  ]);
}
