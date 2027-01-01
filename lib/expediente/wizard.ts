import { ageInBogota } from "@/lib/expediente/adult-age";
import { hiddenFamilyFields, withFamilyAnswers } from "@/lib/expediente/family";
import {
  impliedAnswers,
  proposedIssueDate,
  screensForChapter,
  SOCIAL_FIELD_IDS,
  socialMediaAnswer,
  type DossierScreen,
} from "@/lib/expediente/screens";
import { hiddenTripFields, withTripAnswers } from "@/lib/expediente/trip";
import { optionsFor } from "@/lib/expediente/options";
import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";
import { boxFor, boxText } from "@/lib/ds160/limits";
import { splitAnswer } from "@/lib/ds160/lists";
import { formatCeacText } from "@/lib/ds160/format";
import { datesAgainstBirth, hiddenWorkFields, reversedDates, startedRecently, withOtherPreviousPlaces, withPreviousJob, withWorkAnswers } from "@/lib/expediente/work";
import { isDoesNotApply, stepIssues } from "@/lib/visa-engine/answer-validation";
import { readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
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
  return withOtherPreviousPlaces(answers, withPreviousJob(answers, withWorkAnswers(answers, withTripAnswers(answers, withFamilyAnswers(answers, change)))));
}

function withSocialAnswer(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  if (change.usesSocialMedia === "no") {
    return { ...change, ...Object.fromEntries(SOCIAL_FIELD_IDS.map((id) => [id, ""])) };
  }
  if (!SOCIAL_FIELD_IDS.some((id) => id in change)) return change;
  return { ...change, usesSocialMedia: socialMediaAnswer({ ...answers, ...change }) };
}

/** What a child is not asked, or is asked in another way. */
const AGE_QUESTIONS = [
  ["maritalStatus", "marital"],
  ["workStatus", "occupation"],
  ["previousJobKind", "previous-job-question"],
] as const;

/** What a change on screen saves. */
export function changePatch(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  let patch = withDerivedAnswers(answers, withSocialAnswer(answers, change));
  if (!("birthDate" in change) || change.birthDate === answers.birthDate) return patch;
  // A birth date corrected later can make somebody a child, or stop making them one.
  for (const [id, screenId] of AGE_QUESTIONS) {
    const merged = { ...answers, ...patch };
    if (merged[id] && !optionsFor(ds160FieldById(id)!, screenId, merged).some((option) => option.value === merged[id])) {
      patch = { ...patch, ...withDerivedAnswers(merged, { [id]: "" }) };
    }
  }
  return patch;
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
    if (!["payerName", "usContactName", "stayName"].includes(id) || !String(answers[id] ?? "").trim() || isDoesNotApply(answers[id])) return [];
    const name = String(answers[id] ?? "");
    const organization = id === "stayName" ? answers.stayType === "hotel" : boxFor(id, answers) !== id;
    if (organization) return boxText("employerName", name).length > 75 ? [{ id, message: "En el DS-160 caben 75 letras. Escríbelo más corto." }] : [];
    return /\d/.test(name) || !/[A-Z]/.test(formatCeacText(name)) ? [{ id, message: "Escribe solo el nombre, sin números." }] : [];
  });
}

const DAYS_IN: Record<string, number> = { days: 1, weeks: 7, months: 28, years: 365 };

/** Answers that are well written and still cannot be true together. */
export function contradictions(answers: Ds160Answers): Array<{ id: string; message: string }> {
  const found: Array<{ id: string; message: string }> = [];
  const text = (id: string) => String(answers[id] ?? "").trim();
  if (text("nationality") && text("otherNationality") === text("nationality")) found.push({ id: "otherNationality", message: "Esa es la nacionalidad que ya pusiste. Elige la otra." });
  if (text("nationality") && splitAnswer("permanentResidenceCountry", text("permanentResidenceCountry")).includes(text("nationality"))) {
    found.push({ id: "permanentResidenceCountry", message: "De ese país ya eres ciudadano. Pon otro o desmarca esta casilla." });
  }
  for (const id of ["spouseBirthDate", "formerSpouseBirthDate"]) {
    const age = ageInBogota(text(id));
    if (age !== null && age >= 0 && age < 14) found.push({ id, message: "Revisa el año. Sería muy joven para ser tu pareja." });
  }
  if (answers.hasUsNumbers === "yes" && !text("usSsn") && !text("usTaxId")) found.push({ id: "usSsn", message: "Escribe al menos uno de los dos números." });
  const arrived = Date.parse(text("lastArrivalDate"));
  const stayed = Number(answers.lastStayDays) * (DAYS_IN[text("lastStayPeriod")] ?? 0);
  if (arrived + stayed * 86_400_000 > Date.now() + 86_400_000) found.push({ id: "lastStayDays", message: "Con esa fecha de llegada, todavía estarías allá. Revisa los dos datos." });
  const visits = [text("lastArrivalDate"), ...readEntries(repeatGroup("otherUsVisits")!, answers.otherUsVisits).map((entry) => String(entry.lastArrivalDate ?? ""))].filter(Boolean);
  if (new Set(visits).size < visits.length) found.push({ id: "otherUsVisits", message: "Hay dos viajes con la misma fecha de llegada. Corrige uno o quítalo." });
  if (answers.previousJobKind === "same" && startedRecently(answers)) found.push({ id: "previousJobKind", message: "Lo de ahora empezó hace menos de 5 años. Elige qué hacías antes." });
  return found;
}

/** What keeps the traveler on this screen. */
export function screenIssues(fields: Ds160Field[], answers: Ds160Answers): Array<{ id: string; message: string }> {
  const issues = stepIssues(fields, answers);
  for (const issue of contradictions(answers)) {
    if (fields.some((field) => field.id === issue.id) && !issues.some((item) => item.id === issue.id)) issues.push(issue);
  }
  const impossible = datesAgainstBirth(answers)
    .filter((id) => fields.some((field) => field.id === id))
    .map((id) => ({ id, message: /^(father|mother)/.test(id) ? "Esta fecha es después de que naciste." : id === "marriageDate" ? "Revisa esta fecha. Uno de los dos sería muy niño." : "Esta fecha es de antes de que nacieras." }));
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
