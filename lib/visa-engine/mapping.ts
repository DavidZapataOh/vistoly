import COUNTRIES from "@/lib/geo/countries.json";
import type { PassportFields } from "@/lib/vault/passport-payload";
import type { ScanAnswers } from "@/lib/visa-engine/types";
import { ds160FieldById, US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type {
  Ds160Answers,
  Ds160AnswerValue,
  Ds160Field,
  Ds160Progress,
  Ds160Schema,
  Ds160ShowIf,
  MissingRequiredField,
} from "@/lib/visa-engine/ds160/types";
import { countsTowardProgress } from "@/lib/expediente/place-progress";
import { isAnswerComplete, mustAnswerField } from "@/lib/visa-engine/ds160/validate";

function isFilled(value: Ds160AnswerValue | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "boolean") return value === true;
  if (typeof value === "number") return Number.isFinite(value);
  return value.trim().length > 0;
}

export function isFieldVisible(field: Ds160Field, answers: Ds160Answers): boolean {
  if (!field.showIf) return true;
  if (!matchesShowIf(field.showIf, answers)) return false;
  // A follow-up disappears together with the question it follows, even if that one keeps an old answer.
  const parent = ds160FieldById(field.showIf.field);
  return !parent || isFieldVisible(parent, answers);
}

export function matchesShowIf(showIf: Ds160ShowIf, answers: Ds160Answers): boolean {
  const current = answers[showIf.field];
  if (showIf.in) {
    return showIf.in.some((candidate) => candidate === current);
  }
  if (showIf.notIn) return !showIf.notIn.some((candidate) => candidate === current);
  if (showIf.notEquals !== undefined) {
    return current !== showIf.notEquals;
  }
  if (showIf.equals !== undefined) {
    return current === showIf.equals;
  }
  return isFilled(current);
}

export function visibleFields(schema: Ds160Schema, answers: Ds160Answers): Ds160Field[] {
  return schema.fields.filter((field) => isFieldVisible(field, answers));
}

const plainText = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** The passport screen says "Colombiana"; the dossier keeps the country code. Unknown words are asked again. */
function nationalityCode(value: string): string | null {
  const typed = plainText(value);
  if (/^colombian[oa]$/.test(typed)) return "COL";
  return COUNTRIES.find(([code, name]) => code!.toLowerCase() === typed || plainText(name!) === typed)?.[0] ?? null;
}

export function prefillFromMrz(passportFields: Partial<PassportFields> | null | undefined): Ds160Answers {
  if (!passportFields) return {};
  const next: Ds160Answers = {};
  if (passportFields.surnames) next.surnames = passportFields.surnames;
  if (passportFields.givenNames) next.givenNames = passportFields.givenNames;
  if (passportFields.passportNumber) next.passportNumber = passportFields.passportNumber;
  const nationality = nationalityCode(passportFields.nationality ?? "");
  if (nationality) next.nationality = nationality;
  if (passportFields.birthDate) next.birthDate = passportFields.birthDate;
  // A passport may carry X or no marker; the DS-160 only accepts M or F, so the traveler answers it.
  if (passportFields.sex === "M" || passportFields.sex === "F") next.sex = passportFields.sex;
  if (passportFields.expiryDate) next.passportExpiryDate = passportFields.expiryDate;
  if (passportFields.issuingState) next.passportIssueCountry = passportFields.issuingState;
  return next;
}

export function prefillFromScanner(scannerAnswers: ScanAnswers | null | undefined): Ds160Answers {
  if (!scannerAnswers) return {};
  const next: Ds160Answers = {};
  if (scannerAnswers.purpose) next.tripPurpose = scannerAnswers.purpose;
  if (typeof scannerAnswers.durationDays === "number") next.stayLengthDays = scannerAnswers.durationDays;
  if (scannerAnswers.companion) {
    next.travelingWithOthers = scannerAnswers.companion === "solo" ? "no" : "yes";
  }
  if (scannerAnswers.occupation) {
    next.occupation = scannerAnswers.occupation;
    // The diagnosis joins students, pensioners, and others; the dossier asks which one.
    if (scannerAnswers.occupation !== "student_other") next.workStatus = scannerAnswers.occupation;
  }
  // The diagnosis joins the employer and whoever invites; on the DS-160 they are two different answers.
  if (scannerAnswers.funding && scannerAnswers.funding !== "employer") next.payer = scannerAnswers.funding;
  if (scannerAnswers.visaHistory === "renewal") next.hadUsVisa = "yes";
  if (scannerAnswers.visaHistory === "first") next.hadUsVisa = "no";
  if (scannerAnswers.visaHistory === "refused") {
    // Someone refused once may have traveled before or after, so that is still to be asked.
    next.visaRefused = "yes";
  }
  if (scannerAnswers.visaHistory === "renewal" || scannerAnswers.visaHistory === "first") {
    next.visaRefused = "no";
  }
  return next;
}

export function mergeAnswers(...parts: Array<Ds160Answers | null | undefined>): Ds160Answers {
  const merged: Ds160Answers = {};
  for (const part of parts) {
    if (!part) continue;
    for (const [key, value] of Object.entries(part)) {
      if (value === undefined) continue;
      merged[key] = value;
    }
  }
  return merged;
}

export function computeChapterProgress(
  schema: Ds160Schema,
  answers: Ds160Answers,
): Ds160Progress {
  const chapters: Ds160Progress["chapters"] = {};
  let chaptersDone = 0;
  for (const chapter of schema.chapters) {
    const requiredVisible = schema.fields.filter(
      (field) => field.chapter === chapter.id && isFieldVisible(field, answers) && (mustAnswerField(field) || !isAnswerComplete(field, answers[field.id])),
    );
    const done = requiredVisible.filter((field) => countsTowardProgress(schema, field, answers)).length;
    const total = requiredVisible.length;
    chapters[chapter.id] = { done, total };
    if (done === total) chaptersDone += 1;
  }
  return {
    chapters_done: chaptersDone,
    chapters_total: schema.chapters.length,
    chapters,
  };
}

export function getMissingRequiredFields(
  schema: Ds160Schema,
  answers: Ds160Answers,
): MissingRequiredField[] {
  return schema.fields
    .filter(
      (field) =>
        // What is optional may stay blank, but what was started has to be finished and well written.
        isFieldVisible(field, answers) && !isAnswerComplete(field, answers[field.id]),
    )
    .map((field) => ({
      id: field.id,
      chapter: field.chapter,
      labelEs: field.labelEs,
    }));
}

export function canMarkDs160Ready(schema: Ds160Schema, answers: Ds160Answers): boolean {
  return getMissingRequiredFields(schema, answers).length === 0;
}

export function defaultSchema(): Ds160Schema {
  return US_B1B2_DS160_SCHEMA;
}
