import { formatCeacText } from "@/lib/ds160/format";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

/**
 * What each text box of the DS-160 takes. The form publishes no list, so each limit is the strictest one known:
 * staying under it is safe even if the box turns out to have more room.
 * Seen in public sources: names 33, street lines 40, cities and states 20, explanations and duties 250.
 * The rest (organizations, job titles, documents, email) are cautious values, still to be compared with the live form.
 */
export type BoxRule = {
  max: number;
  /** "plain" boxes may refuse dots and commas, so they never get them. */
  signs: "name" | "plain" | "text";
};

const NAME = /(Surnames|GivenNames)$|^(surnames|givenNames|otherNames|otherGivenNames|payerName|companionName|usContactName|relativeName|previousSupervisor)$/;
const EXPLANATION = /(Explain|Duties|Reason)$/;
const ORGANIZATION = new Set(["employerName", "previousEmployer", "schoolName", "groupName", "organizationNames", "stayName"]);
const SHORT_TEXT = new Set(["jobTitle", "previousJobTitle", "schoolCourse", "militaryRank", "militarySpecialty", "clanName", "payerCompanyRelationship"]);
const DOCUMENT = new Set(["passportNumber", "nationalId", "otherPassportNumber", "lostPassportNumber", "usDriverLicenseNumber", "visaNumber", "arrivalFlight", "departureFlight"]);

export const EMAIL_LENGTH = 50;
export const LISTED_PLACE_LENGTH = 40;

export function boxRule(fieldId: string): BoxRule | null {
  if (EXPLANATION.test(fieldId)) return { max: 250, signs: "text" };
  if (NAME.test(fieldId)) return { max: 33, signs: "name" };
  if (ORGANIZATION.has(fieldId)) return { max: 75, signs: "plain" };
  if (SHORT_TEXT.has(fieldId)) return { max: 40, signs: "plain" };
  if (DOCUMENT.has(fieldId)) return { max: 20, signs: "plain" };
  return null;
}

/** Initials lose their dots (S.A.S. is SAS) and any other dot or comma becomes a space. */
export function withoutDots(text: string): string {
  return text
    .replace(/\b([A-Z0-9])\.(?=[A-Z0-9]\b)/g, "$1")
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SHORT_ORGANIZATION: Array<[RegExp, string]> = [
  [/\bINSTITUCION EDUCATIVA\b/g, "IE"],
  [/\bINSTITUTO\b/g, "INST"],
  [/\bUNIVERSIDAD\b/g, "UNIV"],
  [/\bCORPORACION\b/g, "CORP"],
  [/\bFUNDACION\b/g, "FUND"],
  [/\bCOOPERATIVA\b/g, "COOP"],
  [/\bCOMPANIA\b/g, "CIA"],
];

/** The payer and the contact share one answer between a person and a company or hotel, which has its own box. */
export function boxFor(fieldId: string, answers: Ds160Answers): string {
  const organization =
    (fieldId === "payerName" && answers.payer === "company") ||
    (fieldId === "usContactName" && ["hotel", "company"].includes(String(answers.usContactRelationship)));
  return organization ? "employerName" : fieldId;
}

/** The text as it goes in the box, whole even when it is too long. */
export function boxText(fieldId: string, text: string): string {
  const clean = formatCeacText(text);
  const rule = boxRule(fieldId);
  if (!rule || rule.signs === "text") return clean;
  const plain = withoutDots(clean);
  // "Valid characters include A-Z and single spaces in between names." The passport also writes OBRIEN and GARCIA PENA.
  if (rule.signs === "name") return plain.replace(/'/g, "").replace(/-/g, " ").replace(/\s+/g, " ").trim();
  if (!ORGANIZATION.has(fieldId) || plain.length <= rule.max) return plain;
  return SHORT_ORGANIZATION.reduce((current, [long, short]) => current.replace(long, short), plain);
}
