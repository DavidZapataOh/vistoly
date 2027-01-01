import { isAnswerComplete, isDoesNotApplyValue } from "@/lib/visa-engine/ds160/validate";
import type { Ds160Answers, Ds160Field, Ds160Schema } from "@/lib/visa-engine/ds160/types";

type PlaceGroupIds = {
  countryId: string;
  cityId: string;
  stateId?: string;
  streetId?: string;
};

const PLACE_GROUPS: PlaceGroupIds[] = [
  { countryId: "birthCountry", cityId: "birthCity", stateId: "birthState" },
  { countryId: "passportIssueCountry", cityId: "passportIssueCity" },
  { countryId: "homeCountry", streetId: "homeStreet", cityId: "homeCity", stateId: "homeState" },
  { countryId: "mailingCountry", streetId: "mailingStreet", cityId: "mailingCity", stateId: "mailingState" },
  { countryId: "payerCountry", streetId: "payerAddress", cityId: "payerCity", stateId: "payerState" },
  { countryId: "spouseAddressCountry", streetId: "spouseAddress", cityId: "spouseAddressCity", stateId: "spouseAddressState" },
  { countryId: "spouseBirthCountry", cityId: "spouseBirthCity" },
  { countryId: "formerSpouseBirthCountry", cityId: "formerSpouseBirthCity" },
  { countryId: "employerCountry", streetId: "employerStreet", cityId: "employerCity", stateId: "employerState" },
  { countryId: "previousEmployerCountry", streetId: "previousEmployerStreet", cityId: "previousEmployerCity", stateId: "previousEmployerState" },
  { countryId: "schoolCountry", streetId: "schoolStreet", cityId: "schoolCity", stateId: "schoolState" },
];

function groupForField(fieldId: string): PlaceGroupIds | undefined {
  return PLACE_GROUPS.find(
    (group) =>
      group.countryId === fieldId ||
      group.cityId === fieldId ||
      group.stateId === fieldId ||
      group.streetId === fieldId,
  );
}

function fieldById(schema: Ds160Schema, id: string): Ds160Field | undefined {
  return schema.fields.find((field) => field.id === id);
}

function stateSettled(field: Ds160Field | undefined, value: Ds160Answers[string]): boolean {
  if (!field) return true;
  if (isDoesNotApplyValue(value)) return field.doesNotApply === true;
  // Birth department is optional in the schema, but the place question is unfinished while it is blank.
  if (field.id === "birthState") return typeof value === "string" && value.trim().length > 0;
  if (!field.required && (value === undefined || value === null || value === "")) return true;
  return isAnswerComplete(field, value);
}

/** A place question counts only when country, city, and department/state are all settled. */
export function isPlaceGroupComplete(schema: Ds160Schema, fieldId: string, answers: Ds160Answers): boolean | null {
  const group = groupForField(fieldId);
  if (!group) return null;
  const country = fieldById(schema, group.countryId);
  const city = fieldById(schema, group.cityId);
  if (!country || !city) return false;
  if (!isAnswerComplete(country, answers[group.countryId])) return false;
  if (!isAnswerComplete(city, answers[group.cityId])) return false;
  if (group.streetId) {
    const street = fieldById(schema, group.streetId);
    if (street && !isAnswerComplete(street, answers[group.streetId])) return false;
  }
  if (group.stateId && !stateSettled(fieldById(schema, group.stateId), answers[group.stateId])) return false;
  return true;
}

export function countsTowardProgress(schema: Ds160Schema, field: Ds160Field, answers: Ds160Answers): boolean {
  const place = isPlaceGroupComplete(schema, field.id, answers);
  if (place !== null) return place;
  return isAnswerComplete(field, answers[field.id]);
}
