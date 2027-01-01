import { readEntries, repeatGroup, writeEntries } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { DO_NOT_KNOW } from "@/lib/visa-engine/ds160/validate";

const WORKING = new Set(["employed", "freelance", "business"]);
const WORKPLACE_FIELD_IDS = ["employerCountry", "employerStreet", "employerCity", "employerState", "employerPhone"];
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
  return ["homeStreet", "homeCity", "primaryPhone"].every((id) => text(answers[id]) !== "");
}

/** Answers that follow from another one about work. */
export function withWorkAnswers(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const patch: Ds160Answers = { ...change };
  const clear = (ids: string[]) => {
    for (const id of ids) patch[id] = "";
  };

  if ("workStatus" in change) {
    const status = { workStatus: change.workStatus ?? "" };
    // The diagnosis and the interview practice use four broad groups.
    patch.occupation = isWorking(status) ? status.workStatus : "student_other";
    // A school is not an employer, so its details do not carry over.
    if (text(answers.workStatus) && isStudent(answers) !== isStudent(status)) {
      clear(["employerName", "jobStartDate", "jobDuties", "workFromHome", ...WORKPLACE_FIELD_IDS]);
      patch.monthlyIncome = "";
    }
  }

  // The DS-160 only asks whether there was an earlier job. Studies go in their own section.
  if ("previousJobKind" in change) patch.previouslyEmployed = change.previousJobKind ? (isWorkKind(change.previousJobKind) ? "yes" : "no") : "";

  const merged = { ...answers, ...patch };
  if (merged.workFromHome === "yes" && isWorking(merged)) {
    const touched = ["workFromHome", ...Object.values(WORKPLACE_FROM_HOME)].some((id) => id in change);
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

/** An earlier job done from today's home has its address, also after the traveler corrects it. */
export function withPreviousPlace(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const merged = { ...answers, ...change };
  if (merged.previousWorkFromHome === "yes") {
    const touched = ["previousWorkFromHome", ...Object.values(PREVIOUS_PLACE_FROM_HOME)].some((id) => id in change);
    return touched ? { ...change, ...fromHome(merged) } : change;
  }
  if (!("previousWorkFromHome" in change) || answers.previousWorkFromHome !== "yes") return change;
  return { ...change, ...Object.fromEntries(Object.keys(PREVIOUS_PLACE_FROM_HOME).map((id) => [id, ""])) };
}

/** The same for every other job in the list. */
export function withOtherPreviousPlaces(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const list = answers.otherPreviousJobs;
  if (!list || "otherPreviousJobs" in change || !Object.values(PREVIOUS_PLACE_FROM_HOME).some((id) => id in change)) return change;
  const entries = readEntries(repeatGroup("otherPreviousJobs")!, list);
  if (!entries.some((entry) => entry.previousWorkFromHome === "yes")) return change;
  const home = fromHome({ ...answers, ...change });
  return { ...change, otherPreviousJobs: writeEntries(entries.map((entry) => (entry.previousWorkFromHome === "yes" ? { ...entry, ...home } : entry))) };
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
    return new Set([
      ...(canWorkFromHome(answers) ? [] : ["previousWorkFromHome"]),
      ...(answers.previousWorkFromHome === "yes" ? Object.keys(PREVIOUS_PLACE_FROM_HOME) : []),
      ...(isSupervisorUnknown(answers) || answers.previousJobKind !== "employed" ? SUPERVISOR_FIELD_IDS : []),
    ]);
  }
  if (screenId !== "workplace") return new Set();
  if (!canWorkFromHome(answers)) return new Set(["workFromHome"]);
  return new Set(answers.workFromHome === "yes" && isWorking(answers) ? WORKPLACE_FIELD_IDS : []);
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
  if (screenId === "previous-workplace" && answers.previousWorkFromHome === "yes") return "Usamos la dirección y el celular que ya nos diste.";
  if (screenId === "previous-workplace" && hadNoBoss(answers)) return "Pon los datos que tenías en ese tiempo. Si usabas tu celular, pon ese.";
  if (screenId === "school-list" && isStudent(answers)) return "Agrega los otros lugares donde estudiaste desde el bachillerato. Donde estudias ahora no va aquí.";
  return null;
}

function currentLabels(answers: Ds160Answers): Record<string, string> {
  if (isStudent(answers)) {
    return {
      jobDuties: "Tu carrera o curso",
      monthlyIncome: "¿Cuánto ganas al mes, en pesos?",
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
      monthlyIncome: "¿Cuánto te queda al mes, en pesos?",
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
    const from = text(answers[start]);
    const to = text(answers[end]);
    return from !== "" && to !== "" && to < from;
  }).map(([, end]) => end);
}

const AFTER_BIRTH = ["passportIssueDate", "lastArrivalDate", "visaIssueDate", "marriageDate", "jobStartDate", "previousJobStart", "schoolStart", "militaryStart"];

/** Dates from before the person was born, and parents born after their child. */
export function datesAgainstBirth(answers: Ds160Answers): string[] {
  const birth = text(answers.birthDate);
  const date = (id: string) => (/^\d{4}-/.test(text(answers[id])) ? text(answers[id]) : "");
  if (!birth) return [];
  return [
    ...AFTER_BIRTH.filter((id) => date(id) && date(id) < birth),
    ...["fatherBirthDate", "motherBirthDate"].filter((id) => date(id) >= birth),
  ];
}
