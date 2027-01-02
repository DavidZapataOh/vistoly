import { knownDate, MONTH_DATE_FIELDS, wholeDate } from "@/lib/expediente/month-date";
import { ageInBogota, bogotaIsoDate } from "@/lib/expediente/adult-age";
import { readEntries, repeatGroup, writeEntries } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { DO_NOT_KNOW } from "@/lib/visa-engine/ds160/validate";

const WORKING = new Set(["employed", "freelance", "business"]);
const WORKPLACE_FIELD_IDS = ["employerCountry", "employerStreet", "employerCity", "employerState", "employerPhone"];
/** What describes a job or a school of today. None of it is true for the next one. */
const CURRENT_JOB_FIELD_IDS = ["occupationArea", "jobTitle", "employerName", "jobStartDate", "jobDuties", "monthlyIncome", "workFromHome", ...WORKPLACE_FIELD_IDS];
const WORKPLACE_FROM_HOME: Record<string, string> = {
  employerCountry: "homeCountry",
  employerStreet: "homeStreet",
  employerCity: "homeCity",
  employerState: "homeState",
  employerPhone: "primaryPhone",
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function isWorking(answers: Ds160Answers): boolean {
  return WORKING.has(text(answers.workStatus));
}

/** Employees work at an address of the company even from home, so only who works for themselves can use their own. */
export function worksForSelf(answers: Ds160Answers): boolean {
  return answers.workStatus === "freelance" || answers.workStatus === "business";
}

const TEEN_AGE = 14;

/** What the traveler does today began less than five years ago, so there was something before. */
export function startedRecently(answers: Ds160Answers): boolean {
  const start = wholeDate(answers.jobStartDate);
  if (!/^\d{4}-/.test(start) || (!isWorking(answers) && !isStudent(answers))) return false;
  const age = ageInBogota(text(answers.birthDate));
  if (age !== null && age < TEEN_AGE) return false;
  const today = bogotaIsoDate();
  return start > `${Number(today.slice(0, 4)) - 5}${today.slice(4)}`;
}

function isWorkKind(kind: unknown): boolean {
  return WORKING.has(text(kind));
}

/** Another entry of the list is always work. The first question also takes everything that was not. */
export function previousKindOptions<T extends { value: string }>(options: T[], screenId: string): T[] {
  return screenId === "previous-job-question" ? options : options.filter((option) => isWorkKind(option.value));
}

export function isStudent(answers: Ds160Answers): boolean {
  return answers.workStatus === "student";
}

/** Working from home copies the home address, so it is offered only once there is one. */
export function canWorkFromHome(answers: Ds160Answers): boolean {
  return ["homeStreet", "homeCity", "homeState", "primaryPhone"].every((id) => text(answers[id]) !== "");
}

/** Answers that follow from another one about work. */
export function withWorkAnswers(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const patch: Ds160Answers = { ...change };
  const clear = (ids: string[]) => {
    for (const id of ids) if (!(id in change)) patch[id] = "";
  };

  if ("workStatus" in change) {
    const status = { workStatus: change.workStatus ?? "" };
    // The diagnosis and the interview practice use four broad groups.
    patch.occupation = isWorking(status) ? status.workStatus : "student_other";
    if (text(answers.workStatus) && answers.workStatus !== status.workStatus) clear(CURRENT_JOB_FIELD_IDS);
  }

  // The DS-160 only asks whether there was an earlier job. Studies go in their own section.
  if ("previousJobKind" in change) {
    // A job written when there was no such question still is a job.
    const isOldJob = text(change.previousEmployer) !== "";
    patch.previouslyEmployed = change.previousJobKind ? (isWorkKind(change.previousJobKind) ? "yes" : "no") : isOldJob ? "yes" : "";
  }

  const merged = { ...answers, ...patch };
  // "Nothing else" stops being true when today's job turns out to be recent.
  if ("jobStartDate" in change && answers.previousJobKind === "same" && startedRecently(merged)) {
    patch.previousJobKind = "";
    patch.previouslyEmployed = "";
  }
  if (merged.workFromHome === "yes" && worksForSelf(merged)) {
    const touched = ["workFromHome", "workStatus", ...Object.values(WORKPLACE_FROM_HOME)].some((id) => id in change);
    if (touched) for (const [id, homeId] of Object.entries(WORKPLACE_FROM_HOME)) patch[id] = merged[homeId] ?? "";
  } else if ("workFromHome" in change && answers.workFromHome === "yes") {
    clear(WORKPLACE_FIELD_IDS);
  }
  return patch;
}

const SUPERVISOR_FIELD_IDS = ["previousSupervisor", "previousSupervisorSurnames"];
const PREVIOUS_PLACE_FROM_HOME: Record<string, string> = {
  previousEmployerCountry: "homeCountry",
  previousEmployerStreet: "homeStreet",
  previousEmployerCity: "homeCity",
  previousEmployerState: "homeState",
  previousEmployerPhone: "primaryPhone",
};

const fromHome = (home: Ds160Answers) =>
  Object.fromEntries(Object.entries(PREVIOUS_PLACE_FROM_HOME).map(([id, homeId]) => [id, home[homeId] ?? ""]));

const PREVIOUS_JOB_FIELD_IDS = repeatGroup("otherPreviousJobs")!.fields.filter((id) => id !== "previousJobKind");

/** What follows from an answer about an earlier job. Another kind of job starts blank, and one done from today's home has its address. */
export function withPreviousJob(answers: Ds160Answers, asked: Ds160Answers): Ds160Answers {
  const isOther = text(answers.previousJobKind) !== "" && text(asked.previousJobKind) !== "" && asked.previousJobKind !== answers.previousJobKind;
  const change = isOther ? { ...Object.fromEntries(PREVIOUS_JOB_FIELD_IDS.map((id) => [id, ""])), ...asked } : asked;
  const merged = { ...answers, ...change };
  if (merged.previousWorkFromHome === "yes" && hadNoBoss(merged)) {
    const touched = ["previousWorkFromHome", ...Object.values(PREVIOUS_PLACE_FROM_HOME)].some((id) => id in change);
    return touched ? { ...change, ...fromHome(merged) } : change;
  }
  if (!("previousWorkFromHome" in change) || answers.previousWorkFromHome !== "yes") return change;
  return { ...Object.fromEntries(Object.keys(PREVIOUS_PLACE_FROM_HOME).map((id) => [id, ""])), ...change };
}

/** The same for every other job in the list. */
export function withOtherPreviousPlaces(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const list = answers.otherPreviousJobs;
  if (!list || "otherPreviousJobs" in change || !Object.values(PREVIOUS_PLACE_FROM_HOME).some((id) => id in change)) return change;
  const entries = readEntries(repeatGroup("otherPreviousJobs")!, list);
  const fromHere = (entry: Ds160Answers) => entry.previousWorkFromHome === "yes" && hadNoBoss(entry);
  if (!entries.some(fromHere)) return change;
  const home = fromHome({ ...answers, ...change });
  return { ...change, otherPreviousJobs: writeEntries(entries.map((entry) => (fromHere(entry) ? { ...entry, ...home } : entry))) };
}

/** Someone who worked for themselves had no boss. */
export function hadNoBoss(answers: Ds160Answers): boolean {
  return answers.previousJobKind === "freelance" || answers.previousJobKind === "business";
}

/** One checkbox covers a boss the traveler does not remember. */
export function isSupervisorUnknown(answers: Ds160Answers): boolean {
  return SUPERVISOR_FIELD_IDS.every((id) => answers[id] === DO_NOT_KNOW);
}

export function supervisorUnknownAnswers(unknown: boolean): Ds160Answers {
  return Object.fromEntries(SUPERVISOR_FIELD_IDS.map((id) => [id, unknown ? DO_NOT_KNOW : ""]));
}

export function hiddenWorkFields(screenId: string, answers: Ds160Answers): Set<string> {
  // The rest of the questions depend on this one.
  if (screenId === "previous-job-question") return new Set(["previouslyEmployed"]);
  if (screenId === "previous-job" && !text(answers.previousJobKind)) {
    return new Set(["previousEmployer", "previousJobTitle", "previousJobDuties", "previousJobStart", "previousJobEnd"]);
  }
  if (screenId === "previous-workplace") {
    const fromHere = canWorkFromHome(answers) && hadNoBoss(answers);
    return new Set([
      ...(fromHere ? [] : ["previousWorkFromHome"]),
      ...(fromHere && answers.previousWorkFromHome === "yes" ? Object.keys(PREVIOUS_PLACE_FROM_HOME) : []),
      ...(isSupervisorUnknown(answers) || answers.previousJobKind !== "employed" ? SUPERVISOR_FIELD_IDS : []),
    ]);
  }
  if (screenId !== "workplace") return new Set();
  if (!canWorkFromHome(answers) || !worksForSelf(answers)) return new Set(["workFromHome"]);
  return new Set(answers.workFromHome === "yes" ? WORKPLACE_FIELD_IDS : []);
}

export function workTitle(screenId: string, answers: Ds160Answers): string | null {
  const past = answers.previousJobKind;
  switch (screenId) {
    case "job":
      if (isStudent(answers)) return "¿Qué estudias?";
      return answers.workStatus === "business" ? "Tu negocio" : null;
    case "workplace":
      if (isStudent(answers)) return "¿Dónde estudias?";
      return answers.workStatus === "business" ? "¿Dónde queda tu negocio?" : null;
    case "previous-job":
      if (past === "business") return "El negocio que tenías";
      return past === "freelance" ? "Cuando trabajabas por tu cuenta" : null;
    case "previous-workplace":
      if (past === "business") return "¿Dónde quedaba tu negocio?";
      return past === "freelance" ? "¿Dónde trabajabas?" : null;
    case "school":
      return isStudent(answers) ? "Antes de lo de ahora, ¿qué estudiaste?" : null;
    default:
      return null;
  }
}

export function workNote(screenId: string, answers: Ds160Answers): string | null {
  if (screenId === "previous-workplace" && answers.previousWorkFromHome === "yes" && hadNoBoss(answers)) return "Usamos la dirección y el celular que ya nos diste.";
  if (screenId === "previous-workplace" && hadNoBoss(answers)) return "Pon los datos que tenías en ese tiempo. Si usabas tu celular, pon ese.";
  if (screenId === "previous-workplace" && answers.previousJobKind === "employed") return "Si no sabes la dirección o el teléfono, búscalos en Google Maps. Si la empresa ya cerró, pon los últimos que tuvo.";
  if (screenId === "school-list" && isStudent(answers)) return "Agrega los otros lugares donde estudiaste desde el bachillerato. Donde estudias ahora no va aquí.";
  return null;
}

/** The DS-160 asks for the income in the money of the country where the person works. */
function currency(answers: Ds160Answers): string {
  return text(answers.homeCountry) && answers.homeCountry !== "COL" ? "en la moneda de donde vives" : "en pesos";
}

function currentLabels(answers: Ds160Answers): Record<string, string> {
  if (isStudent(answers)) {
    return {
      jobDuties: "Tu carrera o curso",
      monthlyIncome: `¿Cuánto ganas al mes, ${currency(answers)}?`,
      employerName: "Colegio, universidad o instituto",
      attendedSchool: "No he estudiado en otro lugar",
    };
  }
  if (answers.workStatus === "freelance") return { employerName: "¿Con qué nombre trabajas?", jobTitle: "¿De qué trabajas?" };
  if (answers.workStatus === "business") {
    return {
      employerName: "Nombre de tu negocio",
      jobTitle: "¿De qué es tu negocio?",
      jobDuties: "¿Qué haces en tu negocio?",
      jobStartDate: "¿Desde cuándo lo tienes?",
      monthlyIncome: `¿Cuánto te queda al mes, ${currency(answers)}?`,
    };
  }
  return {};
}

function previousLabels(answers: Ds160Answers): Record<string, string> {
  if (answers.previousJobKind === "freelance") return { previousEmployer: "¿Con qué nombre trabajabas?", previousJobTitle: "¿De qué trabajabas?" };
  if (answers.previousJobKind === "business") {
    return {
      previousEmployer: "Nombre de tu negocio",
      previousJobDuties: "¿Qué hacías en tu negocio?",
      previousJobStart: "¿Cuándo lo empezaste?",
      previousJobEnd: "¿Hasta cuándo lo tuviste?",
    };
  }
  return {};
}

export function workLabels(answers: Ds160Answers): Record<string, string> {
  return {
    monthlyIncome: `¿Cuánto ganas al mes, ${currency(answers)}?`,
    ...currentLabels(answers),
    ...previousLabels(answers),
    ...((text(answers.homeCountry) && answers.homeCountry !== "COL") || answers.beenToUs === "yes"
      ? { traveledAbroad: "No he viajado a otro país en esos 5 años" }
      : {}),
  };
}

export function workHints(answers: Ds160Answers): Record<string, string> {
  const hints: Record<string, string> = hadNoBoss(answers) ? { previousEmployer: "Si no tenía nombre, escribe el tuyo" } : {};
  if (isStudent(answers)) hints.jobDuties = "Administración de empresas, quinto semestre";
  if (answers.workStatus === "freelance" || answers.workStatus === "business") hints.employerName = "Si no tiene nombre, escribe el tuyo";
  if (answers.previousJobKind === "freelance") hints.previousEmployer = "Tu nombre o el de tu marca";
  if (answers.workStatus === "freelance") hints.employerName = "Tu nombre o el de tu marca";
  if (answers.workStatus === "freelance") hints.jobTitle = "Electricista, diseñadora...";
  if (answers.workStatus === "business") hints.jobTitle = "Panadería, taller, tienda de ropa...";
  return hints;
}

const DATE_PAIRS = [
  ["previousJobStart", "previousJobEnd"],
  ["schoolStart", "schoolEnd"],
  ["militaryStart", "militaryEnd"],
] as const;

/** End dates that come before their start date. */
export function reversedDates(answers: Ds160Answers): string[] {
  return DATE_PAIRS.filter(([start, end]) => {
    const from = MONTH_DATE_FIELDS.has(start) ? knownDate(start, answers) : text(answers[start]);
    const to = MONTH_DATE_FIELDS.has(end) ? knownDate(end, answers) : text(answers[end]);
    return from !== "" && to !== "" && to < from;
  }).map(([, end]) => end);
}

const AFTER_BIRTH = ["passportIssueDate", "lastArrivalDate", "visaIssueDate", "jobStartDate", "previousJobStart", "schoolStart", "militaryStart"];

const MARRIED_FIELDS = ["birthDate", "formerSpouseBirthDate"];
const YOUNGEST_MARRIAGE = 12;
const yearsAfter = (date: string, years: number) => `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;

/** Dates from before the person was born, and parents born after their child. */
export function datesAgainstBirth(answers: Ds160Answers): string[] {
  const birth = text(answers.birthDate);
  const date = (id: string) => (/^\d{4}-/.test(text(answers[id])) ? (MONTH_DATE_FIELDS.has(id) ? knownDate(id, answers) : text(answers[id])) : "");
  if (!birth) return [];
  return [
    ...AFTER_BIRTH.filter((id) => date(id) && date(id) < birth),
    ...MARRIED_FIELDS.filter((id) => date(id) && date("marriageDate") && date("marriageDate") < yearsAfter(date(id), YOUNGEST_MARRIAGE)).slice(0, 1).map(() => "marriageDate"),
    ...["fatherBirthDate", "motherBirthDate"].filter((id) => date(id) >= birth),
  ];
}
