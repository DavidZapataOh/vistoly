import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { readEntries, repeatGroup, writeEntries } from "@/lib/visa-engine/ds160/repeat";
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
  return {
    ...Object.fromEntries(PARENT_DATA.map((name) => [`${parent}${name}`, unknown ? DO_NOT_KNOW : ""])),
    [`${parent}InUs`]: unknown ? "no" : "",
    [`${parent}Status`]: "",
  };
}

const WITH_PARTNER = new Set(["married", "common_law", "separated"]);
/** Lists of people whose entries also say what they are to the traveler. */
const RELATIONSHIPS: Array<{ id: string; listId?: string }> = [
  { id: "payerRelationship" },
  { id: "companionRelationship", listId: "otherCompanions" },
  { id: "relativeRelationship", listId: "otherImmediateRelatives" },
  { id: "usContactRelationship" },
];

/** Answers that follow from another one about the family. */
export function withFamilyAnswers(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const patch: Ds160Answers = { ...change };
  for (const parent of ["father", "mother"] as const) {
    if (!PARENT_DATA.some((name) => `${parent}${name}` in change) || `${parent}InUs` in change) continue;
    // Without any name there is nobody to ask a birthday about.
    if (isParentUnknown(parent, { ...answers, ...change })) Object.assign(patch, parentUnknownAnswers(parent, true));
  }
  // Nobody is the spouse of someone who says they have none.
  if (change.maritalStatus && !WITH_PARTNER.has(String(change.maritalStatus))) {
    for (const { id, listId } of RELATIONSHIPS) {
      if (answers[id] === "spouse") patch[id] = "";
      const entries = listId ? readEntries(repeatGroup(listId)!, answers[listId]) : [];
      if (listId && entries.some((entry) => entry[id] === "spouse")) {
        patch[listId] = writeEntries(entries.map((entry) => (entry[id] === "spouse" ? { ...entry, [id]: "" } : entry)));
      }
    }
  }
  return patch;
}

export type RelativesInUs = "none" | "close" | "distant";

export const RELATIVES_OPTIONS: Array<{ value: RelativesInUs; labelEs: string; answers: Ds160Answers }> = [
  { value: "none", labelEs: "No", answers: { immediateRelativesInUs: "no", otherRelativesInUs: "no" } },
  {
    value: "close",
    labelEs: "Sí: esposo, esposa o pareja con la que vivo, prometido, prometida, hijos o hermanos",
    answers: { immediateRelativesInUs: "yes", otherRelativesInUs: "" },
  },
  {
    value: "distant",
    labelEs: "Sí, pero más lejana: tíos, primos, abuelos",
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

export function partnerTitle(answers: Ds160Answers): string {
  if (answers.maritalStatus === "widowed") return "Tu esposo o esposa que falleció";
  return answers.maritalStatus === "common_law" ? "Tu pareja" : "Tu esposo o esposa";
}
