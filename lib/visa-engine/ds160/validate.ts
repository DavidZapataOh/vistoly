import { formatCeacPhone, formatCeacPlace, formatCeacStreet, formatCeacText, transliterateToAscii } from "@/lib/ds160/format";
import { boxRule, boxText, EMAIL_LENGTH, LISTED_PLACE_LENGTH, withoutDots } from "@/lib/ds160/limits";
import { splitAnswer } from "@/lib/ds160/lists";
import { readSocialAccounts } from "@/lib/ds160/social";
import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import { isMonthOnly, MONTH_DATE_FIELDS, wholeDate } from "@/lib/expediente/month-date";
import { appliesToEntry, MAX_LIST_LENGTH, readEntries, repeatGroup } from "./repeat";
import { ds160FieldById } from "./schema";
import type { Ds160AnswerValue, Ds160Field } from "./types";

export const DOES_NOT_APPLY = "DOES_NOT_APPLY";
export const DO_NOT_KNOW = "DO_NOT_KNOW";

const EMAIL_RE = /^[A-Z0-9_%+-]+(\.[A-Z0-9_%+-]+)*@([A-Z0-9]([A-Z0-9-]*[A-Z0-9])?\.)+[A-Z]{2,}$/i;
const PHONE_RE = /^\+?[0-9(][0-9\s().-]{5,20}[0-9](\s*ext\.?\s*\d{1,6})?$/i;
const PASSPORT_RE = /^(?=.*\d)[A-Z0-9]{5,15}$/i;
const NATIONAL_ID_RE = /^(?=(?:.*\d){4})[0-9A-Z.-]{5,20}$/i;
/** Eight letters or numbers, or twelve on a border crossing card. */
const VISA_NUMBER_RE = /^(?=(?:.*\d){6})([A-Z0-9]{8}|[A-Z0-9]{12})$/i;
/** Longest answer the server saves. */
export const MAX_ANSWER_LENGTH = 2000;
/** These boxes can also hold a company, which may have numbers. */
const ORGANIZATION_IN_NAME = new Set(["payerName", "usContactName"]);

/** True when the DS-160 has no room for the text. A person's long name is official, so it is cut in the guide instead. */
export function tooLongFor(fieldId: string, text: string): boolean {
  if (/Street$|^(payer|spouse)Address$/.test(fieldId)) return formatCeacStreet(text).cut;
  if (/(City|State)$/.test(fieldId)) return formatCeacPlace(withoutDots(formatCeacText(text))).cut;
  if (fieldId === "visitPlaces") return splitAnswer(fieldId, text).some((place) => formatCeacText(place).length > LISTED_PLACE_LENGTH);
  const rule = boxRule(fieldId);
  return rule !== null && rule.signs !== "name" && splitAnswer(fieldId, text).some((part) => boxText(fieldId, part).length > rule.max);
}

/** Dates of things that already happened. */
const PAST_DATE_FIELDS = new Set([
  "birthDate",
  "passportIssueDate",
  "lastArrivalDate",
  "visaIssueDate",
  "fatherBirthDate",
  "motherBirthDate",
  "spouseBirthDate",
  "formerSpouseBirthDate",
  "marriageDate",
  "marriageEndDate",
  "jobStartDate",
  "previousJobStart",
  "schoolStart",
  "militaryStart",
  "militaryEnd",
]);
export const BEFORE_TODAY_FIELDS = new Set(["schoolStart", "previousJobStart", "schoolEnd", "previousJobEnd"]);
const PERSON_NAME_FIELD = /(Surnames|GivenNames|Name|previousSupervisor)$|^(surnames|givenNames|otherNames|otherGivenNames)$/;
const NOT_A_PERSON = /^(fullNameNative|employerName|schoolName|groupName|clanName|payerName|stayName|usContactName)$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDoesNotApplyValue(value: Ds160AnswerValue | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "_");
  return normalized === DOES_NOT_APPLY || normalized === "NO_APLICA" || normalized === "N/A";
}

export function isDoNotKnowValue(value: Ds160AnswerValue | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "_");
  return normalized === DO_NOT_KNOW || normalized === "NO_LO_SE" || normalized === "NO_LO_SÉ";
}

function isBlank(value: Ds160AnswerValue | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "boolean") return value !== true;
  if (typeof value === "number") return !Number.isFinite(value);
  return value.trim().length === 0;
}

function isRealIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // A year typed in a hurry arrives as 0202.
  if (year < 1850 || year > new Date().getUTCFullYear() + 50) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function optionValues(field: Ds160Field): Set<string> {
  return new Set((field.options ?? []).map((option) => option.value));
}

export function isAnswerValid(field: Ds160Field, value: Ds160AnswerValue | undefined): boolean {
  if (field.doesNotApply && isDoesNotApplyValue(value)) return true;
  if (field.doesNotKnow && (isDoNotKnowValue(value) || isDoesNotApplyValue(value))) return true;
  if (isBlank(value)) return false;

  if (field.type === "checkbox") return value === true;

  const group = repeatGroup(field.id);
  if (group) {
    const entries = readEntries(group, value);
    return (
      String(value).length <= MAX_LIST_LENGTH &&
      entries.length <= group.max &&
      entries.every((entry) =>
        group.fields.every((id) => {
          const question = ds160FieldById(id)!;
          return !appliesToEntry(group, question, entry) || isAnswerComplete(question, entry[id]);
        }),
      )
    );
  }

  if (field.type === "yesno" || field.type === "select") {
    return typeof value === "string" && optionValues(field).has(value);
  }

  if (field.type === "number") {
    const numeric = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (!Number.isFinite(numeric)) return false;
    if (field.id === "stayLengthDays" || field.id === "lastStayDays") {
      return Number.isInteger(numeric) && numeric >= 1 && numeric <= (field.id === "lastStayDays" ? 9999 : 999);
    }
    if (field.id === "monthlyIncome") return numeric >= 0 && numeric <= 1_000_000_000;
    return true;
  }

  if (typeof value !== "string" && typeof value !== "number") return false;
  const text = String(value).trim();
  if (text.length > MAX_ANSWER_LENGTH || tooLongFor(field.id, text)) return false;
  if (typeof field.maxLength === "number" && field.maxLength > 0 && text.length > field.maxLength) {
    return false;
  }

  if (field.type === "date") {
    const date = MONTH_DATE_FIELDS.has(field.id) ? wholeDate(text) : text;
    if (!isRealIsoDate(date)) return false;
    const today = bogotaIsoDate();
    // "Date of Attendance To cannot be equal to or later than today", says the form. It says the same of a job.
    if (BEFORE_TODAY_FIELDS.has(field.id)) return date < today || (isMonthOnly(text) && date === today);
    return !PAST_DATE_FIELDS.has(field.id) || date <= today;
  }

  const isEmail = (value: string) => EMAIL_RE.test(value) && value.length <= EMAIL_LENGTH;
  const isPhone = (value: string) => PHONE_RE.test(value.replace(/^\+\s+/, "+").replace(/[.\s]+$/, "")) && formatCeacPhone(value).length >= 7 && formatCeacPhone(value).length <= 15;
  const everyPart = (check: (value: string) => boolean) => {
    const parts = splitAnswer(field.id, text);
    return parts.length > 0 && parts.every(check);
  };
  if (field.type === "email") return isEmail(text);
  if (field.type === "tel") return isPhone(text);
  if (field.id === "otherEmails") return everyPart(isEmail);
  if (field.id === "otherPhones") return everyPart(isPhone);
  if (field.id === "usSsn" || field.id === "usTaxId") return text.replace(/\D/g, "").length === 9;
  if (field.id === "visaLostYear") return /^(19|20)\d{2}$/.test(text) && Number(text) <= new Date().getUTCFullYear();

  if (field.id === "passportNumber") return PASSPORT_RE.test(text.replace(/\s/g, ""));
  if (field.id === "nationalId") return NATIONAL_ID_RE.test(text.replace(/\s/g, ""));

  if (field.id === "visaNumber") return VISA_NUMBER_RE.test(text.replace(/[\s-]/g, ""));
  if (/^(otherPassportNumber|lostPassportNumber|usDriverLicenseNumber)$/.test(field.id) && !/\d/.test(text)) return false;
  if (field.id === "socialOther") {
    const accounts = readSocialAccounts(text);
    return accounts.length > 0 && accounts.every(Boolean);
  }
  // These three ask for the user, which never has spaces. Facebook also shows people by their name.
  if (/^social(Instagram|TikTok|X)$/.test(field.id)) return /^\S+$/.test(text) && /[A-Z0-9]/i.test(text);

  if (/Postal$/.test(field.id)) return /\d/.test(text) && /^[A-Z0-9][A-Z0-9 -]{0,9}$/i.test(text);
  if (field.verbatim) return text.length > 0;
  // A letter with no plain form would vanish from the middle of a name or an address.
  if (field.type === "text" && /(?![A-Za-z])\p{L}/u.test(transliterateToAscii(text))) return false;
  if (boxRule(field.id)?.signs === "name" && !ORGANIZATION_IN_NAME.has(field.id) && /\d/.test(text)) return false;
  // What the DS-160 would take out entirely is not an answer: signs, emojis, other alphabets.
  const isPerson = PERSON_NAME_FIELD.test(field.id) && !NOT_A_PERSON.test(field.id);
  return (isPerson ? /[A-Z]/ : /[A-Z0-9]/).test(formatCeacText(text));
}

/**
 * CEAC accepts "Does Not Apply" or "Do Not Know" on some optional fields, but it never accepts them blank.
 * Fields marked blankDoesNotApply may stay blank here, because their blank is written as "Does Not Apply".
 * The wizard, progress, checkout gate, and signing gate all share this rule.
 */
export function mustAnswerField(field: Ds160Field): boolean {
  if (field.blankDoesNotApply) return field.required;
  return field.required || field.doesNotApply === true || field.doesNotKnow === true;
}

export function isAnswerComplete(field: Ds160Field, value: Ds160AnswerValue | undefined): boolean {
  if (!mustAnswerField(field) && isBlank(value)) return true;
  return isAnswerValid(field, value);
}
