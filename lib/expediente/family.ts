import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { DO_NOT_KNOW } from "@/lib/visa-engine/ds160/validate";

export type Parent = "father" | "mother";

const PARENT_DATA = ["Surnames", "GivenNames", "BirthDate"];

export function parentForScreen(screenId: string): Parent | null {
  return screenId === "father" || screenId === "mother" ? screenId : null;
}

/** One checkbox covers a parent the traveler never met or knows nothing about. */
export function isParentUnknown(parent: Parent, answers: Ds160Answers): boolean {
  return answers[`${parent}Surnames`] === DO_NOT_KNOW && answers[`${parent}GivenNames`] === DO_NOT_KNOW;
}

export function parentUnknownAnswers(parent: Parent, unknown: boolean): Ds160Answers {
  return Object.fromEntries(PARENT_DATA.map((name) => [`${parent}${name}`, unknown ? DO_NOT_KNOW : ""]));
}

export type RelativesInUs = "none" | "close" | "distant";

export const RELATIVES_OPTIONS: Array<{ value: RelativesInUs; labelEs: string; answers: Ds160Answers }> = [
  { value: "none", labelEs: "No", answers: { immediateRelativesInUs: "no", otherRelativesInUs: "no" } },
  {
    value: "close",
    labelEs: "Sí: pareja, hijos o hermanos",
    answers: { immediateRelativesInUs: "yes", otherRelativesInUs: "" },
  },
  {
    value: "distant",
    labelEs: "Sí, pero más lejana: tíos, primos",
    answers: { immediateRelativesInUs: "no", otherRelativesInUs: "yes" },
  },
];

export function relativesInUs(answers: Ds160Answers): RelativesInUs | null {
  if (answers.immediateRelativesInUs === "yes") return "close";
  if (answers.immediateRelativesInUs !== "no") return null;
  if (answers.otherRelativesInUs === "yes") return "distant";
  return answers.otherRelativesInUs === "no" ? "none" : null;
}

export function hiddenFamilyFields(screenId: string, answers: Ds160Answers): Set<string> {
  const parent = parentForScreen(screenId);
  if (parent && isParentUnknown(parent, answers)) return new Set(PARENT_DATA.map((name) => `${parent}${name}`));
  if (screenId === "relatives") return new Set(["immediateRelativesInUs", "otherRelativesInUs"]);
  return new Set();
}

/** The DS-160 asks someone who is legally separated about that marriage, like someone divorced. */
export function separatedTitle(screenId: string, answers: Ds160Answers): string | null {
  if (answers.maritalStatus !== "separated") return null;
  if (screenId === "former-partner") return "Tu esposo o esposa";
  return screenId === "former-marriage" ? "Tu matrimonio" : null;
}

export function separatedLabels(answers: Ds160Answers): Record<string, string> {
  return answers.maritalStatus === "separated"
    ? { marriageEndDate: "¿Cuándo se separaron?", marriageEndCountry: "¿En qué país se separaron?" }
    : {};
}

export function partnerTitle(answers: Ds160Answers): string {
  if (answers.maritalStatus === "widowed") return "Tu esposo o esposa que falleció";
  return answers.maritalStatus === "common_law" ? "Tu pareja" : "Tu esposo o esposa";
}
