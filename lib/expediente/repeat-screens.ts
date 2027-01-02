import { DOSSIER_SCREENS, type DossierScreen } from "@/lib/expediente/screens";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { appliesToEntry, repeatGroup, type RepeatEntry } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import COUNTRIES from "@/lib/geo/countries.json";
import { usStateName } from "@/lib/geo/us-states";
import { isAnswerComplete, isDoNotKnowValue } from "@/lib/visa-engine/ds160/validate";

type RepeatUi = {
  addEs: string;
  /** Screens that ask one entry, with the same boxes as the first time. */
  screens: DossierScreen[];
};

const SCREENS = new Map(DOSSIER_SCREENS.map((screen) => [screen.id, screen]));

/** Their notes speak of the first time, or of the whole list. */
const NOTES_OF_THE_FIRST = new Set(["relatives", "us-history", "cases", "identity", "stay"]);

function askAgain(id: string, titleEs: string, change: Partial<DossierScreen> = {}): DossierScreen {
  const { confirm: _confirm, titleAsks: _asks, toggles: _toggles, checklistNone: _none, leads: _leads, noteEs, ...screen } = SCREENS.get(id)!;
  return { ...screen, titleEs, ...(NOTES_OF_THE_FIRST.has(id) ? {} : { noteEs }), ...change, labels: { ...screen.labels, ...change.labels } };
}

const UI: Record<string, RepeatUi> = {
  otherPreviousJobs: {
    addEs: "Agregar algo más",
    screens: [
      askAgain("previous-job", "¿Qué más hacías?", {
        fields: ["previousJobKind", ...SCREENS.get("previous-job")!.fields],
        labels: { previousJobKind: "Elige una" },
      }),
      askAgain("previous-workplace", "¿Dónde quedaba ese trabajo?", { toggles: SCREENS.get("previous-workplace")!.toggles }),
    ],
  },
  otherSchools: {
    addEs: "Agregar otro estudio",
    screens: [
      askAgain("school", "¿Qué más estudiaste?", { fields: ["schoolName", "schoolCourse", "schoolStart", "schoolEnd"] }),
      askAgain("school-place", "¿Dónde queda?"),
    ],
  },
  otherCompanions: {
    addEs: "Agregar otra persona",
    screens: [
      askAgain("companions", "¿Quién más va?", { id: "other-companion", fields: ["companionName", "companionSurnames", "companionRelationship"] }),
    ],
  },
  otherUsVisits: {
    addEs: "Agregar otro viaje",
    screens: [
      askAgain("us-history", "Otro viaje a Estados Unidos", {
        id: "other-visit",
        fields: ["lastArrivalDate", "lastStayPeriod", "lastStayDays"],
        noteEs: "Si no recuerdas el día exacto, pon el 1 de ese mes.",
        labels: { lastArrivalDate: "¿Cuándo llegaste?" },
      }),
    ],
  },
  otherNationalities: {
    addEs: "Agregar otra nacionalidad",
    screens: [
      askAgain("identity", "¿Qué otra nacionalidad?", {
        id: "other-nationality",
        fields: ["otherNationality", "otherPassport", "otherPassportNumber"],
        toggles: { otherPassport: SCREENS.get("identity")!.toggles!.otherPassport! },
      }),
    ],
  },
  otherUsLicenses: {
    addEs: "Agregar otra licencia",
    screens: [askAgain("us-history", "Otra licencia de Estados Unidos", { id: "other-license", fields: ["usDriverLicenseNumber", "usDriverLicenseState"] })],
  },
  moreOtherNames: {
    addEs: "Agregar otro nombre",
    screens: [askAgain("cases", "¿Qué otro nombre usaste?", { id: "other-name", fields: ["otherNames", "otherGivenNames"] })],
  },
  otherLostPassports: {
    addEs: "Agregar otro pasaporte",
    screens: [askAgain("cases", "Otro pasaporte perdido", { id: "other-lost-passport", fields: ["lostPassportCountry", "lostPassportNumber", "lostPassportExplain"] })],
  },
  otherMilitary: {
    addEs: "Agregar otro servicio",
    screens: [
      askAgain("cases", "Otro servicio militar", {
        id: "other-military",
        fields: ["militaryCountry", "militaryBranch", "militaryRank", "militarySpecialty", "militaryStart", "militaryEnd"],
      }),
    ],
  },
  otherFormerSpouses: {
    addEs: "Agregar otro matrimonio",
    screens: [
      askAgain("former-partner", "¿Con quién te casaste?"),
      askAgain("former-marriage", "Ese matrimonio", {
        fields: ["marriageDate", "marriageEndHow", "marriageEndDate", "marriageEndCountry"],
        labels: { marriageEndDate: "¿Cuándo terminó?", marriageEndCountry: "¿En qué país terminó?" },
        toggles: { marriageEndHow: { labelEs: "Esa persona falleció", checked: "Death", explicit: true } },
      }),
    ],
  },
  otherImmediateRelatives: {
    addEs: "Agregar otro familiar",
    screens: [
      askAgain("relatives", "Otro familiar en Estados Unidos", {
        id: "other-relative",
        fields: ["relativeName", "relativeSurnames", "relativeRelationship", "relativeStatus"],
      }),
    ],
  },
};

export function repeatUi(listId: string): RepeatUi {
  return UI[listId]!;
}

const fieldById = new Map(US_B1B2_DS160_SCHEMA.fields.map((field) => [field.id, field]));

/** The questions of the screen that make sense with what this entry already says. */
export function entryFields(listId: string, screen: DossierScreen, entry: Ds160Answers): Ds160Field[] {
  const group = repeatGroup(listId)!;
  return screen.fields.map((id) => fieldById.get(id)!).filter((field) => appliesToEntry(group, field, entry));
}

const STAY_UNITS: Record<string, [string, string]> = { days: ["día", "días"], weeks: ["semana", "semanas"], months: ["mes", "meses"], years: ["año", "años"] };
const countryNameEs = (code: string) => (COUNTRIES as string[][]).find(([item]) => item === code)?.[1] ?? code;

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function monthOf(value: unknown): string {
  const date = /^(\d{4})-(\d{2})(-\d{2})?$/.exec(String(value ?? ""));
  return date ? `${MONTHS[Number(date[2]) - 1]} ${date[1]}` : "";
}

const joined = (parts: string[], separator: string) => parts.filter(Boolean).join(separator);

/** The main facts of an entry, to recognize it in the list. */
export function entrySummary(listId: string, entry: Ds160Answers | RepeatEntry): { title: string; detail: string; dates: string } {
  const text = (id: string) => String(entry[id] ?? "").trim();
  const option = (id: string) => fieldById.get(id)?.options?.find((item) => item.value === entry[id])?.labelEs ?? "";
  const range = (start: string, end: string) => joined([monthOf(entry[start]), monthOf(entry[end])], " – ");
  switch (listId) {
    case "otherPreviousJobs":
      return { title: text("previousEmployer"), detail: ({ business: "Negocio propio", freelance: joined(["Por tu cuenta", text("previousJobTitle")], " · ") } as Record<string, string>)[String(entry.previousJobKind)] ?? text("previousJobTitle"), dates: range("previousJobStart", "previousJobEnd") };
    case "otherSchools":
      return { title: text("schoolName"), detail: text("schoolCourse"), dates: range("schoolStart", "schoolEnd") };
    case "otherCompanions":
      return { title: joined([text("companionName"), text("companionSurnames")], " "), detail: option("companionRelationship"), dates: "" };
    case "otherUsVisits": {
      const count = text("lastStayDays");
      const [one, many] = STAY_UNITS[text("lastStayPeriod")] ?? STAY_UNITS.days!;
      const detail = entry.lastStayPeriod === "hours" ? "Menos de un día" : count ? `${count} ${count === "1" ? one : many}` : "";
      return { title: monthOf(entry.lastArrivalDate), detail, dates: "" };
    }
    case "otherNationalities":
      return { title: countryNameEs(text("otherNationality")), detail: entry.otherPassport === "yes" ? "Con pasaporte" : "", dates: "" };
    case "otherUsLicenses":
      return { title: text("usDriverLicenseState") ? usStateName(text("usDriverLicenseState")) : "", detail: isDoNotKnowValue(entry.usDriverLicenseNumber) ? "" : text("usDriverLicenseNumber"), dates: "" };
    case "moreOtherNames":
      return { title: joined([text("otherGivenNames"), text("otherNames")], " "), detail: "", dates: "" };
    case "otherLostPassports":
      return { title: text("lostPassportCountry") ? `Pasaporte de ${countryNameEs(text("lostPassportCountry"))}` : "", detail: isDoNotKnowValue(entry.lostPassportNumber) ? "" : text("lostPassportNumber"), dates: "" };
    case "otherMilitary":
      return { title: option("militaryBranch"), detail: countryNameEs(text("militaryCountry")), dates: range("militaryStart", "militaryEnd") };
    case "otherFormerSpouses":
      return {
        title: joined([text("formerSpouseGivenNames"), text("formerSpouseSurnames")], " "),
        detail: "",
        dates: range("marriageDate", "marriageEndDate"),
      };
    default:
      return {
        title: joined([text("relativeName"), text("relativeSurnames")], " "),
        detail: joined([option("relativeRelationship"), option("relativeStatus")], " · "),
        dates: "",
      };
  }
}

/** The first entry lives in the plain fields, so it counts as finished with the same rules. */
export function isEntryComplete(listId: string, entry: Ds160Answers): boolean {
  const group = repeatGroup(listId)!;
  return group.fields.every((id) => !appliesToEntry(group, fieldById.get(id)!, entry) || isAnswerComplete(fieldById.get(id)!, entry[id]));
}

/** An entry that was opened and left without typing anything. Countries fill themselves. */
export function isEntryBlank(entry: RepeatEntry): boolean {
  return Object.entries(entry).every(([id, value]) => /(Country|ationality)$/.test(id) || id === "lastStayPeriod" || value === null || String(value).trim() === "");
}
