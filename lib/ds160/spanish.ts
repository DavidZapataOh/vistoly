import { isMonthOnly } from "@/lib/expediente/month-date";
import { ageOf, optionsFor } from "@/lib/expediente/options";
import { screenForField } from "@/lib/expediente/screens";
import { tripLabels } from "@/lib/expediente/trip";
import { workLabels } from "@/lib/expediente/work";
import countryNames from "@/lib/geo/countries.json";
import { usStateName } from "@/lib/geo/us-states";
import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { isDoesNotApplyValue, isDoNotKnowValue } from "@/lib/visa-engine/ds160/validate";

const COUNTRY_NAMES = new Map(countryNames as Array<[string, string]>);
const COUNTRY_FIELD = /(Country|ationality|countriesVisited)$/;
const US_STATE_FIELD = /^(us|usContact|usDriverLicense)State$/;
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Questions that only make sense below the title of their screen in the dossier. */
const QUESTIONS: Record<string, string> = {
  fullNameNative: "Tu nombre en otro alfabeto, como el chino o el árabe",
  hasTelecode: "¿Tu nombre tiene un código numérico? Es para nombres en chino",
  mailingSame: "¿Tu dirección de correspondencia es la misma?",
  homeCountry: "País donde vives",
  homeStreet: "Dirección de tu casa",
  homeCity: "Ciudad donde vives",
  homeState: "Departamento o estado donde vives",
  homePostal: "Código postal de tu casa",
  mailingCountry: "País de tu dirección de correspondencia",
  mailingCity: "Ciudad de tu dirección de correspondencia",
  mailingState: "Departamento o estado de tu dirección de correspondencia",
  mailingPostal: "Código postal de tu dirección de correspondencia",
  payerPostal: "Código postal de quien paga",
  spouseAddressPostal: "Código postal de tu pareja",
  previousEmployerPostal: "Código postal de ese trabajo",
  schoolPostal: "Código postal de donde estudiaste",
  secondaryPhone: "Otro teléfono que uses hoy",
  permanentResidenceCountry: "País donde tienes la residencia permanente",
  lostPassportCountry: "País que expidió el pasaporte perdido",
  lostPassportNumber: "Número del pasaporte perdido",
  militaryCountry: "País donde prestaste servicio militar",
  militaryBranch: "Fuerza en la que prestaste servicio",
  militaryRank: "Rango militar",
  militarySpecialty: "Qué hacías en el servicio militar",
  militaryStart: "Fecha en que empezaste el servicio militar",
  militaryEnd: "Fecha en que terminaste el servicio militar",
  organizationNames: "Nombre de la fundación, gremio u organización",
  clanName: "Nombre del clan o comunidad",
};

const WORKPLACE: Record<string, string> = {
  employerCountry: "País",
  employerStreet: "Dirección",
  employerCity: "Ciudad",
  employerState: "Departamento o estado",
  employerPostal: "Código postal",
  employerPhone: "Teléfono",
};

/** Boxes of the form the dossier does not show. Vistoly fills them. */
const NOT_ASKED = /Postal$|^(fullNameNative|hasTelecode|mailingSame)$/;

export function countrySpanish(code: string): string {
  return COUNTRY_NAMES.get(code) ?? code;
}

export function questionSpanish(field: Ds160Field, answers: Ds160Answers): string {
  if (field.id === "nationalId" && (ageOf(answers) ?? 18) < 18) return "Número de la tarjeta de identidad o del registro civil";
  // The checkboxes of the dossier say the opposite of some questions, so a yes would read as a no.
  const byPerson = field.type === "yesno" ? undefined : { ...workLabels(answers), ...tripLabels(answers) }[field.id];
  if (!byPerson && WORKPLACE[field.id]) {
    const place = answers.workStatus === "student" ? "de donde estudias" : answers.workStatus === "business" ? "de tu negocio" : "de tu trabajo";
    return `${WORKPLACE[field.id]} ${place}`;
  }
  return byPerson ?? QUESTIONS[field.id] ?? field.labelEs;
}

function dateSpanish(value: string): string {
  const [year, month, day] = value.split("-");
  const name = MONTHS[Number(month) - 1];
  if (!name) return value;
  return day ? `${Number(day)} de ${name} de ${year}` : `${name} de ${year}, sin el día`;
}

/** The answer as the traveler gave it, in words. Empty when there is none. */
export function answerSpanish(field: Ds160Field, answers: Ds160Answers): string {
  const saved = answers[field.id];
  const value = String(saved ?? "").trim() || String(field.assumed ?? "").trim();
  if (!value) return field.blankDoesNotApply ? "No aplica" : "";
  if (isDoNotKnowValue(value)) return "No sé";
  if (isDoesNotApplyValue(value)) return field.doesNotKnow ? "No sé" : (field.doesNotApplyEs ?? "No aplica");
  if (field.id === "spouseSameAddress" && value === "no" && answers.spouseAddressUnknown === "yes") return "No, y no sé dónde vive";
  const option =
    optionsFor(field, screenForField(field.id)?.id ?? "", answers).find((item) => item.value === value) ??
    field.options?.find((item) => item.value === value);
  if (option) return option.labelEs;
  if (field.type === "yesno") return value === "yes" ? "Sí" : "No";
  if (field.type === "date" || isMonthOnly(value)) return dateSpanish(value);
  if (COUNTRY_FIELD.test(field.id)) return value.split(",").map((code) => countrySpanish(code.trim())).join(", ");
  if (US_STATE_FIELD.test(field.id)) return usStateName(value);
  if (field.id === "monthlyIncome" && /^\d+$/.test(value)) return `$${value.replace(/\B(?=(\d{3})+$)/g, ".")}`;
  return value;
}

/** Where the traveler changes this answer, on the way back to the guide. */
export function editHref(fieldId: string): string | undefined {
  const field = ds160FieldById(fieldId);
  return field && !NOT_ASKED.test(fieldId) && screenForField(fieldId) ? `/expediente/${field.chapter}?pregunta=${fieldId}&desde=guia` : undefined;
}
