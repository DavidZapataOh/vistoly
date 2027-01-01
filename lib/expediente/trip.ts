import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { DOES_NOT_APPLY } from "@/lib/visa-engine/ds160/validate";

const DAY_MS = 86_400_000;
const CONTACT_FIELD_IDS = [
  "usContactName",
  "usContactSurnames",
  "usContactRelationship",
  "usContactStreet",
  "usContactCity",
  "usContactState",
  "usContactPhone",
  "usContactEmail",
];
const PAYER_FIELD_IDS = [
  "payerName",
  "payerSurnames",
  "payerRelationship",
  "payerCompanyRelationship",
  "payerPhone",
  "payerEmail",
  "payerSameAddress",
  "payerAddress",
  "payerCity",
  "payerState",
  "payerCountry",
];
/** The U.S. contact reuses what the traveler already said about the place to stay. */
const CONTACT_FROM_STAY: Record<string, string> = {
  usContactName: "stayName",
  usContactSurnames: "staySurnames",
  usContactStreet: "usStreet",
  usContactCity: "usCity",
  usContactState: "usState",
};

function text(value: Ds160Answers[string] | undefined): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

function utc(value: Ds160Answers[string] | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(time).toISOString().slice(0, 10) === text(value) ? time : null;
}

/** Day of return for a stay of that many days, or null while either answer is missing. */
export function returnDate(answers: Ds160Answers): string | null {
  const arrival = utc(answers.arrivalDate);
  const days = Number(answers.stayLengthDays);
  if (arrival === null || !Number.isInteger(days) || days < 1 || days > 3650) return null;
  return new Date(arrival + days * DAY_MS).toISOString().slice(0, 10);
}

/** Adds the answers that follow from what the traveler just changed. */
export function withTripAnswers(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  const patch: Ds160Answers = { ...change };
  const value = (id: string) => (id in patch ? patch[id] : answers[id]);

  if ("tripEndDate" in change) {
    const start = utc(value("arrivalDate"));
    const end = utc(change.tripEndDate);
    if (start !== null && end !== null && end > start) patch.stayLengthDays = Math.round((end - start) / DAY_MS);
  } else if ("arrivalDate" in change || "stayLengthDays" in change) {
    patch.tripEndDate = returnDate({ ...answers, ...change }) ?? "";
  }

  // A company is not a person, so nothing said about one is true for the other.
  if ("payer" in change && (change.payer === "company") !== (answers.payer === "company")) {
    for (const id of PAYER_FIELD_IDS) patch[id] = "";
    if (change.payer === "company") patch.payerSameAddress = "no";
  }
  if (change.payerSameAddress === "no" && answers.payer === "host_us" && !text(answers.payerCountry)) patch.payerCountry = "USA";

  const clearContact = () => {
    for (const id of CONTACT_FIELD_IDS) patch[id] = "";
  };
  if ("stayType" in change && change.stayType !== answers.stayType) {
    if (text(answers.stayType)) {
      patch.stayName = "";
      patch.staySurnames = "";
    }
    if (answers.contactSource === "hotel" || answers.contactSource === "host") {
      patch.contactSource = "";
      clearContact();
    }
  }
  if ("contactSource" in change && change.contactSource !== answers.contactSource) clearContact();

  const source = value("contactSource");
  const touchesStay = Object.values(CONTACT_FROM_STAY).some((id) => id in change);
  if ((source === "hotel" || source === "host") && ("contactSource" in change || touchesStay)) {
    for (const [contactId, stayId] of Object.entries(CONTACT_FROM_STAY)) patch[contactId] = value(stayId) ?? "";
    if (source === "hotel") {
      patch.usContactRelationship = "hotel";
      if (!text(value("usContactEmail"))) patch.usContactEmail = DOES_NOT_APPLY;
    }
  }

  return patch;
}

export type UsHistory = "first" | "been" | "visa-only";

export const US_HISTORY_OPTIONS: Array<{ value: UsHistory; labelEs: string; answers: Ds160Answers }> = [
  { value: "first", labelEs: "No, sería mi primera vez", answers: { beenToUs: "no", hadUsVisa: "no" } },
  { value: "been", labelEs: "Sí, ya he ido", answers: { beenToUs: "yes", hadUsVisa: "yes" } },
  { value: "visa-only", labelEs: "Tuve visa, pero no viajé", answers: { beenToUs: "no", hadUsVisa: "yes" } },
];

export function usHistory(answers: Ds160Answers): UsHistory | null {
  if (answers.beenToUs === "yes") return "been";
  if (answers.hadUsVisa === "no") return "first";
  if (answers.beenToUs === "no" && answers.hadUsVisa === "yes") return "visa-only";
  return null;
}

export function tripTitle(screenId: string, answers: Ds160Answers): string | null {
  return screenId === "payer-home" && answers.payer === "company" ? "¿Dónde queda esa empresa?" : null;
}

export function tripLabels(answers: Ds160Answers): Record<string, string> {
  return {
    ...(answers.stayType ? { stayName: answers.stayType === "hotel" ? "Nombre del hotel" : "Nombres de la persona" } : {}),
    ...(answers.payer === "company" ? { payerName: "Nombre de la empresa" } : {}),
    ...(answers.contactSource === "hotel" ? { usContactPhone: "Teléfono del hotel donde te quedas" } : {}),
  };
}

export function tripNotes(answers: Ds160Answers): Record<string, string> {
  return answers.contactSource === "hotel"
    ? { usContactPhone: "El formulario pide un contacto allá, entonces ponemos tu hotel." }
    : {};
}

/** Fields of a trip screen that are answered for the traveler or make no sense yet. */
export function hiddenTripFields(screenId: string, answers: Ds160Answers): Set<string> {
  const hidden = new Set<string>();
  if (screenId === "trip-dates") hidden.add(answers.specificPlans === "yes" ? "stayLengthDays" : "tripEndDate");
  if (screenId === "stay" && !text(answers.stayType)) {
    for (const id of ["stayName", "usStreet", "usCity", "usState"]) if (!text(answers[id])) hidden.add(id);
  }
  if (screenId === "payer" && answers.payer === "company") hidden.add("payerSameAddress");
  if (screenId === "us-history") hidden.add("beenToUs").add("hadUsVisa");
  if (screenId === "us-contact") {
    if (!text(answers.contactSource)) {
      for (const id of CONTACT_FIELD_IDS) if (!text(answers[id])) hidden.add(id);
    }
    if (answers.contactSource === "hotel" || answers.contactSource === "host") {
      for (const id of Object.keys(CONTACT_FROM_STAY)) if (text(answers[id])) hidden.add(id);
    }
    if (answers.contactSource === "hotel") hidden.add("usContactRelationship").add("usContactEmail");
  }
  return hidden;
}

/** People who stay at a hotel are not offered a host, and the other way around. */
export function contactSourceAllowed(source: string, answers: Ds160Answers): boolean {
  if (source === "hotel") return answers.stayType !== "host";
  if (source === "host") return answers.stayType === "host";
  return true;
}
