import type { Ds160AnswerValue, Ds160Answers, Ds160Field } from "./types";

/** Questions the DS-160 repeats for every job, trip, or person. The first answer uses the plain fields. */
export type RepeatGroup = {
  /** Field that holds the rest, as a JSON list of answers with the same ids as the first one. */
  listId: string;
  fields: string[];
  /** The DS-160 has room for this many besides the first one. */
  max: number;
  /** Answers that hold for these entries whatever the traveler says about today. */
  context?: Ds160Answers;
};

export type RepeatEntry = Record<string, Ds160AnswerValue>;

/** Text written when this was a single box. It stays with the entry until the traveler fills the questions. */
export const OLD_TEXT = "oldText";
/** Room for every entry with its longest texts. */
export const MAX_LIST_LENGTH = 20_000;

export const REPEAT_GROUPS: RepeatGroup[] = [
  {
    listId: "otherPreviousJobs",
    fields: [
      "previousJobKind",
      "previousWorkFromHome",
      "previousEmployer",
      "previousEmployerCountry",
      "previousEmployerStreet",
      "previousEmployerCity",
      "previousEmployerState",
      "previousEmployerPostal",
      "previousEmployerPhone",
      "previousJobTitle",
      "previousSupervisor",
      "previousSupervisorSurnames",
      "previousJobStart",
      "previousJobEnd",
      "previousJobDuties",
    ],
    // "Previous two employers only", says the help of the form.
    max: 1,
  },
  {
    listId: "otherSchools",
    fields: ["schoolName", "schoolCourse", "schoolStart", "schoolEnd", "schoolCountry", "schoolStreet", "schoolCity", "schoolState", "schoolPostal"],
    max: 10,
  },
  { listId: "otherCompanions", fields: ["companionName", "companionSurnames", "companionRelationship"], max: 7 },
  { listId: "otherUsVisits", fields: ["lastArrivalDate", "lastStayDays", "lastStayPeriod"], max: 4 },
  { listId: "otherNationalities", fields: ["otherNationality", "otherPassport", "otherPassportNumber"], max: 3 },
  { listId: "otherUsLicenses", fields: ["usDriverLicenseNumber", "usDriverLicenseState"], max: 2 },
  { listId: "moreOtherNames", fields: ["otherNames", "otherGivenNames"], max: 3 },
  { listId: "otherLostPassports", fields: ["lostPassportCountry", "lostPassportNumber", "lostPassportExplain"], max: 3 },
  {
    listId: "otherMilitary",
    fields: ["militaryCountry", "militaryBranch", "militaryRank", "militarySpecialty", "militaryStart", "militaryEnd"],
    max: 2,
  },
  {
    listId: "otherFormerSpouses",
    fields: [
      "formerSpouseSurnames",
      "formerSpouseGivenNames",
      "formerSpouseBirthDate",
      "formerSpouseNationality",
      "formerSpouseBirthCountry",
      "formerSpouseBirthCity",
      "marriageDate",
      "marriageEndDate",
      "marriageEndHow",
      "marriageEndCountry",
    ],
    max: 5,
    context: { maritalStatus: "divorced" },
  },
  {
    listId: "otherImmediateRelatives",
    fields: ["relativeName", "relativeSurnames", "relativeRelationship", "relativeStatus"],
    max: 6,
  },
];

export function repeatGroup(listId: string): RepeatGroup | undefined {
  return REPEAT_GROUPS.find((group) => group.listId === listId);
}

function isAnswer(value: unknown): value is Ds160AnswerValue {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

export function readEntries(group: RepeatGroup, value: Ds160AnswerValue | undefined): RepeatEntry[] {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const known = new Set([...group.fields, OLD_TEXT]);
      return parsed
        .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item))
        .map((item) => Object.fromEntries(Object.entries(item).filter(([id, answer]) => known.has(id) && isAnswer(answer))) as RepeatEntry);
    }
  } catch {
    // Written before the questions were split.
  }
  return [{ [OLD_TEXT]: raw }];
}

export function writeEntries(entries: RepeatEntry[]): string {
  return entries.length > 0 ? JSON.stringify(entries) : "";
}

/** All the answers as they read for one entry, without anything left from the first one. */
export function entryAnswers(group: RepeatGroup, answers: Ds160Answers, entry: RepeatEntry): Ds160Answers {
  return { ...answers, ...group.context, ...Object.fromEntries(group.fields.map((id) => [id, ""])), ...entry };
}

/** False when another answer of the same entry makes this question pointless, like the boss of someone who had a business. */
export function appliesToEntry(group: RepeatGroup, field: Ds160Field, entry: Ds160Answers): boolean {
  const rule = field.showIf;
  if (!rule || !group.fields.includes(rule.field)) return true;
  const answer = entry[rule.field];
  if (rule.in) return rule.in.includes(answer ?? null);
  if (rule.notIn) return !rule.notIn.includes(answer ?? null);
  return rule.notEquals !== undefined ? answer !== rule.notEquals : answer === rule.equals;
}

/** Id of a question for the second entry on, such as schoolName~2. */
export function entryFieldId(fieldId: string, index: number): string {
  return `${fieldId}~${index + 2}`;
}

export function plainFieldId(id: string): string {
  return id.split("~")[0]!;
}
