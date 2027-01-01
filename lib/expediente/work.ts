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

/** One checkbox covers a boss the traveler does not remember. */
export function isSupervisorUnknown(answers: Ds160Answers): boolean {
  return SUPERVISOR_FIELD_IDS.every((id) => answers[id] === DO_NOT_KNOW);
}

export function supervisorUnknownAnswers(unknown: boolean): Ds160Answers {
  return Object.fromEntries(SUPERVISOR_FIELD_IDS.map((id) => [id, unknown ? DO_NOT_KNOW : ""]));
}

export function hiddenWorkFields(screenId: string, answers: Ds160Answers): Set<string> {
  if (screenId === "previous-workplace" && isSupervisorUnknown(answers)) return new Set(SUPERVISOR_FIELD_IDS);
  if (screenId !== "workplace") return new Set();
  if (!canWorkFromHome(answers)) return new Set(["workFromHome"]);
  return new Set(answers.workFromHome === "yes" && isWorking(answers) ? WORKPLACE_FIELD_IDS : []);
}

export function workTitle(screenId: string, answers: Ds160Answers): string | null {
  if (isStudent(answers) && screenId === "job") return "¿Qué estudias?";
  if (isStudent(answers) && screenId === "workplace") return "¿Dónde estudias?";
  if (!isWorking(answers) && screenId === "previous-job-question") return "¿Has trabajado alguna vez?";
  return null;
}

export function workLabels(answers: Ds160Answers): Record<string, string> {
  if (isStudent(answers)) {
    return {
      jobDuties: "Tu carrera o curso",
      monthlyIncome: "¿Cuánto ganas al mes, en pesos?",
      employerName: "Colegio, universidad o instituto",
    };
  }
  if (answers.workStatus === "freelance" || answers.workStatus === "business") return { employerName: "Nombre de tu negocio" };
  return {};
}

export function workHints(answers: Ds160Answers): Record<string, string> {
  if (isStudent(answers)) return { jobDuties: "Administración de empresas, quinto semestre" };
  if (answers.workStatus === "freelance" || answers.workStatus === "business") {
    return { employerName: "Si no tiene nombre, escribe el tuyo" };
  }
  return {};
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
