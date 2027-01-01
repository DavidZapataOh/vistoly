import { entryTitle, screenHints, screenLabels, screenNote, screenTitle } from "@/lib/expediente/screen-copy";
import type { DossierScreen } from "@/lib/expediente/screens";
import { hiddenScreenFields } from "@/lib/expediente/wizard";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";

export type SeenScreen = { screen: string; text: string; answers: Ds160Answers };

/** Everything a screen says to this traveler, as it reads once it is answered. */
export function readScreen(screen: DossierScreen, fields: Ds160Field[], answers: Ds160Answers, isEntry = false): SeenScreen {
  const hidden = hiddenScreenFields(screen.id, answers);
  const labels = screenLabels(screen, answers);
  const hints = screenHints(screen, answers);
  const visible = fields.filter((field) => !hidden.has(field.id));
  const lines = [
    isEntry ? entryTitle(screen, answers) : screenTitle(screen, answers),
    screenNote(screen, answers) ?? "",
    ...visible.flatMap((field) => [// The place boxes name this one by country.
      /State$/.test(field.id) && !/^us/.test(field.id) ? "Departamento" : (labels[field.id] ?? field.labelEs),
      hints[field.id] ?? ""]),
  ];
  return { screen: screen.id, text: lines.filter(Boolean).join(" | "), answers: { ...answers } };
}

type Rule = { screens: RegExp; when: (answers: Ds160Answers) => boolean; never: RegExp };

const working = (a: Ds160Answers) => ["employed", "freelance", "business"].includes(String(a.workStatus));

/** Words that make no sense for someone in that situation. Written from the situations, not from the code. */
const RULES: Rule[] = [
  { screens: /^(job|workplace)$/, when: (a) => a.workStatus === "business", never: /tu cargo|de la empresa|en qué trabajas|tu trabajo\?|dónde trabajas|cuánto ganas|estudia/i },
  { screens: /^(job|workplace)$/, when: (a) => a.workStatus === "freelance", never: /tu cargo|de la empresa|jefe|estudia/i },
  { screens: /^(job|workplace)$/, when: (a) => a.workStatus === "employed", never: /negocio|estudia|carrera/i },
  { screens: /^(job|workplace)$/, when: (a) => a.workStatus === "student", never: /tu cargo|en qué trabajas|dónde trabajas|negocio|empresa\b(?!s)|desde mi casa/i },
  { screens: /^previous-(job|workplace)$/, when: (a) => a.previousJobKind === "business", never: /jefe|cargo|\bEmpresa\b|ese trabajo|de qué trabajabas|google/i },
  { screens: /^previous-(job|workplace)$/, when: (a) => a.previousJobKind === "freelance", never: /jefe|cargo|\bEmpresa\b|ese trabajo|google/i },
  { screens: /^previous-(job|workplace)$/, when: (a) => a.previousJobKind === "employed", never: /tu negocio|si no tenía nombre/i },
  { screens: /^previous-workplace$/, when: (a) => a.previousWorkFromHome === "yes", never: /País|Dirección \||Teléfono|google|usabas tu celular/i },
  { screens: /^previous-job-question$/, when: (a) => !working(a), never: /otro trabajo/i },
  { screens: /^school$/, when: (a) => a.workStatus === "student", never: /lo último/i },
  { screens: /^(former-|marriage)/, when: (a) => a.maritalStatus === "separated", never: /divorci|matrimonio anterior|^Tu ex/i },
  { screens: /^partner/, when: (a) => a.maritalStatus === "widowed", never: /vivimos|dónde vive/i },
  { screens: /^partner/, when: (a) => a.maritalStatus === "common_law", never: /espos/i },
  { screens: /^payer/, when: (a) => a.payer === "company", never: /Apellidos|Nombres|qué es tuyo|dónde vive|vive conmigo/i },
  { screens: /^stay$/, when: (a) => a.stayType === "hotel", never: /Apellidos|de la persona/i },
  { screens: /^us-contact$/, when: (a) => a.contactSource === "hotel", never: /Apellidos|qué es tuyo|Nombres/i },
  { screens: /^travel-languages$/, when: (a) => (Boolean(a.homeCountry) && a.homeCountry !== "COL") || a.beenToUs === "yes", never: /no he salido de Colombia/i },
];

export function nonsense(seen: SeenScreen[]): string[] {
  return seen.flatMap(({ screen, text, answers }) =>
    RULES.filter((rule) => rule.screens.test(screen) && rule.when(answers) && rule.never.test(text)).map((rule) => `${screen} says ${rule.never.exec(text)![0]}: ${text}`),
  );
}
