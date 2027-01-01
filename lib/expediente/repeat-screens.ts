import { DOSSIER_SCREENS, type DossierScreen } from "@/lib/expediente/screens";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { appliesToEntry, repeatGroup, type RepeatEntry } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { isAnswerComplete } from "@/lib/visa-engine/ds160/validate";

type RepeatUi = {
  addEs: string;
  /** Screens that ask one entry, with the same boxes as the first time. */
  screens: DossierScreen[];
};

const SCREENS = new Map(DOSSIER_SCREENS.map((screen) => [screen.id, screen]));

function askAgain(id: string, titleEs: string, change: Partial<DossierScreen> = {}): DossierScreen {
  const { confirm: _confirm, titleAsks: _asks, toggles: _toggles, ...screen } = SCREENS.get(id)!;
  return { ...screen, titleEs, ...change, labels: { ...screen.labels, ...change.labels } };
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
        fields: ["lastArrivalDate", "lastStayDays"],
        noteEs: "Si no recuerdas el día exacto, pon el 1 de ese mes.",
        labels: { lastArrivalDate: "¿Cuándo llegaste?" },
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

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function monthOf(value: unknown): string {
  const date = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(value ?? ""));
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
      const days = text("lastStayDays");
      return { title: monthOf(entry.lastArrivalDate), detail: days ? `${days} ${days === "1" ? "día" : "días"}` : "", dates: "" };
    }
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
  return Object.entries(entry).every(([id, value]) => /(Country|ationality)$/.test(id) || value === null || String(value).trim() === "");
}
