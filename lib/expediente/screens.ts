import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";

/** A yes/no answer shown as one checkbox. Unchecked is stored too, once the traveler continues. */
export type ScreenToggle = { labelEs: string; checked: "yes" | "no" };

/** Questions the traveler answers together. Fields stay in the DS-160 schema; only the presentation changes. */
export type DossierScreen = {
  id: string;
  chapter: string;
  titleEs: string;
  noteEs?: string;
  fields: string[];
  labels?: Record<string, string>;
  hints?: Record<string, string>;
  toggles?: Record<string, ScreenToggle>;
  /** Show the answers as a list to confirm once they are all there. */
  confirm?: boolean;
};

export const SOCIAL_FIELD_IDS = ["socialInstagram", "socialFacebook", "socialTikTok", "socialX", "socialOther"];

export const DOSSIER_SCREENS: DossierScreen[] = [
  {
    id: "passport",
    chapter: "pasaporte-personal",
    titleEs: "Revisa los datos de tu pasaporte",
    confirm: true,
    fields: [
      "surnames",
      "givenNames",
      "fullNameNative",
      "sex",
      "birthDate",
      "nationality",
      "passportNumber",
      "passportIssueDate",
      "passportExpiryDate",
    ],
  },
  {
    id: "passport-place",
    chapter: "pasaporte-personal",
    titleEs: "¿Dónde sacaste el pasaporte?",
    fields: ["passportIssueCountry", "passportIssueCity"],
    labels: { passportIssueCountry: "País", passportIssueCity: "Ciudad" },
  },
  {
    id: "birth",
    chapter: "pasaporte-personal",
    titleEs: "¿Dónde naciste?",
    fields: ["birthCountry", "birthCity", "birthState"],
    labels: { birthCountry: "País", birthCity: "Ciudad" },
  },
  {
    id: "identity",
    chapter: "pasaporte-personal",
    titleEs: "Tu cédula",
    fields: ["nationalId", "hasOtherNationality", "otherNationality"],
    hints: { nationalId: "Sin puntos" },
    toggles: { hasOtherNationality: { labelEs: "Tengo otra nacionalidad", checked: "yes" } },
    labels: { otherNationality: "¿Cuál?" },
  },
  {
    id: "marital",
    chapter: "pasaporte-personal",
    titleEs: "¿Cuál es tu estado civil?",
    fields: ["maritalStatus"],
  },
  {
    id: "home",
    chapter: "direccion-contacto",
    titleEs: "¿Dónde vives?",
    fields: [
      "homeCountry",
      "homeStreet",
      "homeCity",
      "homeState",
      "mailingCountry",
      "mailingStreet",
      "mailingCity",
      "mailingState",
      "homePostal",
    ],
    labels: { homeCountry: "País", homeStreet: "Dirección" },
    hints: { homeStreet: "Calle, número y apartamento" },
  },
  {
    id: "contact",
    chapter: "direccion-contacto",
    titleEs: "Tu celular y tu correo",
    fields: ["primaryPhone", "usedOtherPhone", "otherPhones", "email", "usedOtherEmail", "otherEmails"],
    labels: { primaryPhone: "Celular", email: "Correo", otherPhones: "¿Cuál número?", otherEmails: "¿Cuál correo?" },
    hints: { primaryPhone: "300 123 4567" },
    toggles: {
      usedOtherPhone: { labelEs: "Tuve otro número en los últimos 5 años", checked: "yes" },
      usedOtherEmail: { labelEs: "Usé otro correo en los últimos 5 años", checked: "yes" },
    },
  },
  {
    id: "social",
    chapter: "direccion-contacto",
    titleEs: "Tus redes sociales",
    noteEs: "El DS-160 pide las que usaste en los últimos 5 años.",
    fields: [...SOCIAL_FIELD_IDS, "usesSocialMedia"],
    hints: Object.fromEntries(SOCIAL_FIELD_IDS.map((id) => [id, id === "socialOther" ? "Red y usuario" : "Tu usuario"])),
    toggles: { usesSocialMedia: { labelEs: "No uso redes sociales", checked: "no" } },
  },
];

export function screensForChapter(chapterId: string): DossierScreen[] {
  return DOSSIER_SCREENS.filter((screen) => screen.chapter === chapterId);
}

export function screenForField(fieldId: string): DossierScreen | undefined {
  return DOSSIER_SCREENS.find((screen) => screen.fields.includes(fieldId));
}

function filled(value: Ds160Answers[string] | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** Social media is answered only when there is a user name or the traveler says there is none. */
export function socialMediaAnswer(answers: Ds160Answers): "yes" | "no" | "" {
  if (SOCIAL_FIELD_IDS.some((id) => filled(answers[id]))) return "yes";
  return answers.usesSocialMedia === "no" ? "no" : "";
}

/** Unchecked boxes on a screen, written down when the traveler continues. */
export function uncheckedToggles(screen: DossierScreen, fields: Ds160Field[], answers: Ds160Answers): Ds160Answers {
  const patch: Ds160Answers = {};
  for (const field of fields) {
    const toggle = screen.toggles?.[field.id];
    if (toggle?.checked === "yes" && !filled(answers[field.id])) patch[field.id] = "no";
  }
  return patch;
}

/** Colombian passports last ten years. This is a proposal the traveler compares with the document. */
export function proposedIssueDate(answers: Ds160Answers): string | null {
  const expiry = answers.passportExpiryDate;
  if (filled(answers.passportIssueDate) || typeof expiry !== "string") return null;
  if (answers.passportIssueCountry !== "COL" && answers.nationality !== "COL") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiry);
  if (!match || (match[2] === "02" && match[3] === "29")) return null;
  const proposed = `${Number(match[1]) - 10}-${match[2]}-${match[3]}`;
  return proposed <= new Date().toISOString().slice(0, 10) ? proposed : null;
}
