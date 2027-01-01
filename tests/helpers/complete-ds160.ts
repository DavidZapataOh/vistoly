import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160AnswerValue, Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { mustAnswerField } from "@/lib/visa-engine/ds160/validate";
import { isFieldVisible } from "@/lib/visa-engine/mapping";

const DATE_DEFAULTS: Record<string, string> = {
  birthDate: "1990-04-12",
  passportIssueDate: "2020-01-10",
  passportExpiryDate: "2032-04-15",
  arrivalDate: "2027-06-01",
  tripEndDate: "2027-06-14",
  lastArrivalDate: "2019-07-01",
  visaIssueDate: "2018-05-01",
  fatherBirthDate: "1960-02-02",
  motherBirthDate: "1962-03-03",
  spouseBirthDate: "1991-05-05",
  jobStartDate: "2018-01-15",
  previousJobStart: "2015-01-15",
  previousJobEnd: "2017-12-15",
  schoolStart: "2008-01-15",
  schoolEnd: "2012-12-15",
};

const SELECT_DEFAULTS: Record<string, string> = {
  sex: "F",
  maritalStatus: "single",
  tripPurpose: "tourism",
  payer: "self",
  workStatus: "retired",
  previousJobKind: "same",
};

function defaultValue(field: Ds160Field): Ds160AnswerValue {
  if (field.type === "checkbox") return true;
  if (field.type === "yesno") return "no";
  if (field.type === "number") return field.id === "stayLengthDays" ? 14 : 3_500_000;
  if (field.type === "date") return DATE_DEFAULTS[field.id] ?? "2000-01-01";
  if (field.type === "select") return SELECT_DEFAULTS[field.id] ?? field.options?.[0]?.value ?? "other";
  if (field.type === "email") return "ana@example.com";
  if (field.type === "tel") return "3001234567";
  if (field.id === "nationality" || field.id === "birthCountry" || field.id === "passportIssueCountry" || field.id === "homeCountry") {
    return "COL";
  }
  if (field.id === "passportNumber") return "AO123456";
  if (field.id === "nationalId") return "1020304050";
  return "VALOR";
}

function isFilled(value: Ds160AnswerValue | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "boolean") return value === true;
  if (typeof value === "number") return Number.isFinite(value);
  return value.trim().length > 0;
}

export function completeDs160Answers(overrides: Ds160Answers = {}): Ds160Answers {
  const answers: Ds160Answers = { ...overrides };
  for (let pass = 0; pass < 6; pass += 1) {
    for (const field of US_B1B2_DS160_SCHEMA.fields) {
      if (!mustAnswerField(field) || !isFieldVisible(field, answers)) continue;
      if (isFilled(answers[field.id])) continue;
      answers[field.id] = defaultValue(field);
    }
  }
  if (!isFilled(answers.birthState)) answers.birthState = "Bogotá, D.C.";
  return { ...answers, ...overrides };
}
