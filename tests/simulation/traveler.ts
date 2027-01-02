import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import { isMonthOnly, knownDate, MONTH_DATE_FIELDS } from "@/lib/expediente/month-date";
import { PLACE_GROUPS } from "@/components/app/place-fields";
import { clientChapters, clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { isParentUnknown, parentForScreen, parentUnknownAnswers, RELATIVES_OPTIONS } from "@/lib/expediente/family";
import { optionsFor } from "@/lib/expediente/options";
import { checklistItems, checklistPatch, screensForChapter, toggleFor, toggleValue, type DossierScreen } from "@/lib/expediente/screens";
import { entryFields, repeatUi } from "@/lib/expediente/repeat-screens";
import { US_HISTORY_OPTIONS } from "@/lib/expediente/trip";
import { isStudent, supervisorUnknownAnswers } from "@/lib/expediente/work";
import { changePatch, hiddenScreenFields, screenAnswers, screenIssues, wizardSteps, type WizardStep } from "@/lib/expediente/wizard";
import countries from "@/lib/geo/countries.json";
import divipola from "@/lib/geo/divipola-places.json";
import { LANGUAGES } from "@/lib/geo/languages";
import { cityValueForPlace } from "@/lib/geo/places";
import { US_STATES } from "@/lib/geo/us-states";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { entryAnswers, readEntries, repeatGroup, writeEntries, type RepeatEntry } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers, Ds160AnswerValue, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { DO_NOT_KNOW, DOES_NOT_APPLY } from "@/lib/visa-engine/ds160/validate";
import { evaluateDs160Coherence } from "@/lib/visa-engine/coherence-ds160";
import { getMissingRequiredFields, mergeAnswers, prefillFromMrz, prefillFromScanner } from "@/lib/visa-engine/mapping";
import { readScreen, type SeenScreen } from "./sense";
import type { ScanAnswers } from "@/lib/visa-engine/types";

/** Same seed, same traveler: a failure can be repeated. */
export function random(seed: number) {
  let state = (seed * 2654435761) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return { int, chance: (p: number) => next() < p, pick: <T,>(list: readonly T[]) => list[int(0, list.length - 1)]! };
}
type Random = ReturnType<typeof random>;

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
/** The dossier goes by the day in Bogotá, which is still yesterday in UTC every evening. */
const bogotaNow = () => Date.now() - 5 * 3_600_000;
const daysFromNow = (days: number) => iso(bogotaNow() + days * DAY);

const GIVEN = ["Ana María", "José Ángel", "Íñigo", "Yurledys", "Jean-Pierre", "D’Angelo", "Juan  Carlos ", "María del Pilar", "Zoë", "Brayan Estiven", "Luz", "Łukasz", "María Fernanda de los Ángeles Guadalupe"];
const SURNAMES = ["Rodríguez Gómez", "Muñoz Ñáñez", "De la Hoz", "O’Brien", "D'Achiardi", "García-Peña", "Ruiz", "Güechá Ibáñez", "Fernández de Castro Villavicencio", "Strauß", "Sørensen"];
const STREETS = [
  "Calle 10 # 20-30",
  "Cra. 43A #1 Sur-50 Torre 3 Apto 1204 Conjunto Residencial Los Almendros",
  "Kilómetro 5 vía Las Palmas, Parcelación El Retiro, casa 14",
  "Vereda El Salado, finca La Esperanza",
  "Cl. 80 N° 12/14 (interior 2)",
  "Diagonal 75B 6-110",
  "Urbanización Ciudadela Nueva Villavicencio manzana 24 casa 15 etapa 2",
];
const US_STREETS = ["1500 Collins Ave", "8001 International Drive, Building 12, Apartment 4406", "350 5th Ave #2100", "9 W 53rd St"];
const PHONES = ["3001234567", "300 123 4567", "+57 300 123 4567", "(604) 444 5566", "604-444-5566", "+1 (305) 555-0123", "57 3001234567", "604 444 5566 ext. 102"];
const ORGANIZATIONS = ["Éxito S.A.", "H&M Colombia", "Ferretería “El Tornillo”", "Panadería Doña Ñoña", "Johnson & Johnson de Colombia S.A.S.", "I.E. San José / Sede B", "Universidad Pontificia Bolivariana seccional Bucaramanga", "Institución Educativa Técnica Agropecuaria Nuestra Señora de la Presentación"];
const TEXTS = [
  "Atiendo clientes y manejo la caja",
  "Vendo ropa; también hago domicilios (50% del tiempo) & cobro cartera",
  "Coordino 12/15 personas…\nReviso facturas: $2.000.000 al mes",
  "Fue en 2019. Me dijeron “no califica” 🙁",
  "Trabajo con niños ".repeat(13).trim(),
];
const FOREIGN_CITIES = ["Madrid", "Caracas", "Ciudad de México", "São Paulo", "Santiago de los Caballeros", "Zürich"];

const LETTERS = "aaaeeeiioouubcdfghjlmnñpqrstvxyzáéíóúüABCDEÑÁ";
const SIGNS = [..."  .,;:-_'’“”\"()/\\#&%$@+*=?¿!¡°ºª0123456789\t\n|<>{}[]~^`´…–—€ßøłçãŞ李Ж🙂\u200b\u00a0"];

/** Words nobody chose, from readable ones to pure symbols. */
function noiseText(r: Random, max: number): string {
  const mess = r.pick([0, 0.03, 0.2, 0.9]);
  const length = r.int(1, r.chance(0.2) ? max * 2 : max);
  let text = "";
  while (text.length < length) text += r.chance(mess) ? r.pick(SIGNS) : r.chance(0.15) ? " " : r.pick([...LETTERS]);
  return text;
}

function noise(r: Random, field: Ds160Field): Ds160AnswerValue | undefined {
  // A baby born this week has no past to ask about.
  if (field.id === "birthDate") return iso(r.chance(0.5) ? Date.UTC(r.int(1926, 2020), r.int(0, 11), r.int(1, 28)) : bogotaNow() + r.int(2, 9000) * DAY);
  switch (field.type) {
    case "date": return r.chance(0.8) ? iso(Date.UTC(r.int(1926, 2060), r.int(0, 11), r.int(1, 31))) : r.pick(["2024-02-31", "0024-01-01", "ayer", "2023-13-01"]);
    case "number": return r.pick([0, 1, -1, r.int(1, 400), r.int(1, 999_999_999), 1.5]);
    case "email": return `${noiseText(r, 20)}@${noiseText(r, 10)}.${r.pick(["co", "com", ""])}`;
    case "tel": return Array.from({ length: r.int(1, 20) }, () => r.pick([..."0123456789012345678901234567890123456789+-() x"])).join("");
    case "text": case "textarea":
      if (/(Country|ationality|State)$/.test(field.id) || ["countriesVisited", "languages"].includes(field.id)) return undefined;
      return noiseText(r, field.type === "textarea" ? 250 : 45);
    default: return undefined;
  }
}

export type Simulation = {
  seed: number;
  scanner: ScanAnswers | null;
  answers: Ds160Answers;
  /** What the page saved, without what the passport and the diagnosis already said. */
  saved: Ds160Answers;
  /** Reasonable answers that a screen did not accept. */
  rejected: Array<{ id: string; value: Ds160AnswerValue }>;
  /** Screens with no way forward. */
  stuck: string[];
  screens: string[];
  seen: SeenScreen[];
};

/** Answers somebody has to give, by question. The ones in capitals are situations and not questions of the page. */
export type Plan = Record<string, string>;
const AGES: Record<string, number> = { baby: 2, child: 10, teen: 16, adult: 35, old: 75 };

class Traveler {
  answers: Ds160Answers = {};
  saved: Ds160Answers = {};
  rejected: Simulation["rejected"] = [];
  stuck: string[] = [];
  screens: string[] = [];
  seen: SeenScreen[] = [];
  private birth: number;
  private correcting = false;
  /** With wild on, whatever is typed is noise: the page may refuse it, but what it takes has to fit the form. */
  constructor(private r: Random, private wild = false, public plan: Plan = {}) {
    this.birth = plan.AGE ? bogotaNow() - AGES[plan.AGE]! * 365.25 * DAY - 40 * DAY : bogotaNow() - r.pick([r.int(300, 6000), r.int(6600, 25_000), r.int(8000, 20_000), r.int(25_000, 33_000)]) * DAY;
  }

  change(change: Ds160Answers) {
    const patch = changePatch(this.answers, change);
    this.answers = { ...this.answers, ...patch };
    Object.assign(this.saved, patch);
    const born = Date.parse(String(change.birthDate ?? ""));
    if (born <= bogotaNow() && born > Date.UTC(1900, 0, 1)) this.birth = born;
  }

  private past(minDays: number, maxDays: number) {
    const lived = Math.floor((bogotaNow() - this.birth) / DAY);
    const oldest = Math.max(Math.min(maxDays, lived - 1), 1);
    return daysFromNow(-this.r.int(Math.min(minDays, oldest), oldest));
  }

  /** Half of the people do not remember the day of a job or of their studies. */
  private value(field: Ds160Field, safe: boolean, screenId = ""): Ds160AnswerValue {
    const value = this.plainValue(field, safe, screenId);
    return MONTH_DATE_FIELDS.has(field.id) && !safe && this.r.chance(0.5) ? String(value).slice(0, 7) : value;
  }

  private plainValue(field: Ds160Field, safe: boolean, screenId = ""): Ds160AnswerValue {
    const { r } = this;
    const id = field.id;
    const after = (startId: string) => {
      const start = Date.parse(knownDate(startId, this.answers)) || this.birth;
      const end = iso(start + r.int(0, Math.max(0, Math.floor((bogotaNow() - start) / DAY) - 1)) * DAY);
      // After a start without its day, the end can fall on today, which the form refuses.
      return isMonthOnly(this.answers[startId]) && end >= bogotaIsoDate() ? bogotaIsoDate().slice(0, 7) : end;
    };
    if (field.type === "checkbox") return true;
    if (field.type === "yesno") return r.chance(0.35) ? "yes" : "no";
    if (field.type === "select") {
      return r.pick(optionsFor(field, screenId, this.answers)).value;
    }
    if (id === "monthlyIncome") return r.pick([0, 1_423_500, 3_500_000, 45_000_000]);
    if (id === "lastStayDays") {
      // As long as they want, if they were back by yesterday.
      const since = Math.floor((bogotaNow() - (Date.parse(String(this.answers.lastArrivalDate)) || 0)) / DAY);
      const longest = Math.floor(since / ({ days: 1, weeks: 7, months: 31, years: 366 }[String(this.answers.lastStayPeriod)] ?? 1));
      if (longest < 1) this.change({ lastStayPeriod: "days" });
      return safe ? 1 : Math.max(1, Math.min(longest, r.pick([1, 2, 7, 15, 30, 90])));
    }
    if (id === "stayLengthDays") return r.pick([1, 7, 15, 30, 90, 180, 364]);
    if (field.type === "date") {
      if (id === "birthDate") return iso(this.birth);
      if (id === "passportExpiryDate") return daysFromNow(r.int(200, 3600));
      if (id === "passportIssueDate") return this.past(1, 3000);
      if (id === "jobStartDate" && this.plan.JOB_START) return this.plan.JOB_START === "recent" ? this.past(30, 1700) : this.past(1900, 9000);
      if (id === "visaIssueDate" && this.plan.VISA_ISSUED) return this.plan.VISA_ISSUED === "before 2008" ? this.past(7200, 9000) : this.past(1, 6000);
      if (id === "arrivalDate") return daysFromNow(r.int(20, 700));
      if (id === "tripEndDate") return iso((Date.parse(String(this.answers.arrivalDate)) || bogotaNow()) + r.int(1, 180) * DAY);
      if (id === "fatherBirthDate" || id === "motherBirthDate") return iso(this.birth - r.int(5800, 18_000) * DAY);
      if (id === "spouseBirthDate" || id === "formerSpouseBirthDate") return daysFromNow(-r.int(6600, 30_000));
      if (id === "marriageDate") {
        const first = Math.max(this.birth, Date.parse(String(this.answers.formerSpouseBirthDate)) || 0) + 4500 * DAY;
        return iso(Math.min(first + r.int(0, 9000) * DAY, bogotaNow() - DAY));
      }
      if (id === "marriageEndDate") return after("marriageDate");
      if (id === "previousJobEnd") return after("previousJobStart");
      if (id === "schoolEnd") return after("schoolStart");
      if (id === "militaryEnd") return after("militaryStart");
      return this.past(1, 9000);
    }
    if (field.type === "email") return r.pick(["ana.perez@correo.co", "JUAN_1@gmail.com", "maria+visa@empresa.com.co"]);
    if (id === "otherPhones" && !safe && r.chance(0.4)) return `${r.pick(PHONES)}${r.pick([", ", " y ", " / ", "; "])}${r.pick(PHONES)}`;
    if (field.type === "tel" || id === "otherPhones") return safe ? "3001234567" : r.pick(PHONES);
    if (id === "otherEmails") return r.pick(["viejo.correo@hotmail.com", "viejo@hotmail.com, otro.mas@gmail.com", "uno@yahoo.es y dos@gmail.com"]);
    const other = this.plan.NATIONALITY === "COL" ? "VEN" : "COL";
    if (this.plan.NATIONALITY && id === "nationality") return this.plan.NATIONALITY;
    if (this.plan.NATIONALITY && r.chance(0.5) && ["otherNationality", "permanentResidenceCountry"].includes(id)) return other;
    if (/(Country|ationality)$/.test(id) && !["permanentResidenceCountry", "otherNationality"].includes(id)) return r.chance(0.7) ? "COL" : r.pick(countries as string[][])[0]!;
    if (id === "countriesVisited") return Array.from(new Set([1, 2, 3].map(() => r.pick(countries as string[][])[0]!))).filter((code) => code !== (this.answers.homeCountry || "COL")).join(", ") || "PAN";
    if (id === "languages") return r.chance(0.6) ? "Español" : Array.from(new Set(["Español", r.pick(LANGUAGES)[0], "Wayuunaiki"])).join(", ");
    if (id === "socialOther") return safe ? "LinkedIn anaperez" : r.pick(["LinkedIn ana-perez", "pinterest: anap, Threads @ana.p", "Snapchat ana99", "https://www.linkedin.com/in/ana-perez", "ana.p en YouTube; BeReal anap"]);
    if (/^social(Instagram|TikTok|X)$/.test(id)) return r.pick(safe ? ["ana.perez"] : ["@ana.perez", "ana_perez-1", "https://www.tiktok.com/@ana.perez"]);
    if (id.startsWith("social")) return r.pick(["@ana.perez", "ana_perez-1", "https://www.facebook.com/ana.perez", "Ana Pérez"]);
    if (/State$/.test(id) && !/^(home|mailing|birth|payer|spouse|employer|previous|school)/.test(id)) return r.pick(US_STATES).code;
    if (id === "passportNumber") return r.pick(["AO123456", "BA987654", "ao 123456"].slice(0, safe ? 2 : 3));
    if (id === "nationalId") return safe ? "1020304050" : r.pick(["1020304050", "1.020.304.050", "1 020 304 050", "CC 1020304050", "T.I. 1020304050"]);
    if (id === "visaNumber") return "L1234567";
    if (/Postal$/.test(id)) return "050021";
    if (id === "permanentResidenceCountry") return Array.from(new Set([1, 2].map(() => r.pick(countries as string[][])[0]!))).filter((code) => code !== this.answers.nationality).join(", ") || "PAN";
    if (id === "otherNationality") return r.pick((countries as string[][]).filter(([code]) => code !== this.answers.nationality))[0]!;
    if (id === "visaLostYear") return String(new Date().getUTCFullYear() - r.int(0, 8));
    if (/(otherPassportNumber|lostPassportNumber|usDriverLicenseNumber)/.test(id)) return "X1234567";
    if (id === "usSsn") return "123-45-6789";
    if (id === "usTaxId") return "912-34-5678";
    if (/Flight$/.test(id)) return "AV 9";
    if (id === "visitPlaces") return r.pick(["Miami, Orlando", "Nueva York / Washington", "Miami y Orlando", "Chicago"]);
    if (/^(us|usContact)Street$/.test(id)) return r.pick(US_STREETS);
    if (/^(us|usContact|arrival|departure)City$/.test(id)) return r.pick(["Miami", "Nueva York", "Orlando", "Rancho Santa Margarita"]);
    if (id === "payerCompanyRelationship") return r.pick(["Es la empresa de mi papá", "Me invitan a una feria / congreso"]);
    if (field.type === "textarea" || /(Reason|CompanyRelationship)$/.test(id)) {
      // A one-line box turns a line break into a space.
      return field.type === "textarea" ? r.pick(TEXTS) : r.pick(TEXTS).replace(/\n/g, " ");
    }
    if (/Surnames$|^surnames$/.test(id) || id === "otherNames") return r.pick(SURNAMES);
    if (id === "otherGivenNames") return r.pick(GIVEN);
    if (id === "clanName") return "Nasa de Tierradentro";
    const company = id === "payerName" && this.answers.payer === "company";
    const hotel = id === "stayName" && this.answers.stayType === "hotel";
    const host = id === "usContactName" && this.answers.contactSource === "company";
    if (company || hotel || host || /^(employerName|previousEmployer|schoolName|groupName|organizationNames)$/.test(id)) return r.pick(ORGANIZATIONS);
    if (/(Name|GivenNames|givenNames|previousSupervisor)$/.test(id)) return r.pick(GIVEN);
    return r.pick(["Auxiliar contable", "Médica / cirujana", "Bachillerato"]);
  }

  private place(groupId: string, fields: Ds160Field[], safe = false) {
    const wild = this.wild && !safe;
    const group = PLACE_GROUPS.find((item) => item.id === groupId)!;
    const has = (id?: string) => id !== undefined && fields.some((field) => field.id === id);
    const { r } = this;
    const country = groupId === "home" ? this.plan.LIVES_IN : undefined;
    if (country ? country === "COL" : r.chance(0.75)) {
      const place = r.pick(divipola.places);
      this.change({
        [group.countryId]: "COL",
        [group.cityId]: cityValueForPlace(place),
        ...(group.stateId ? { [group.stateId]: place.department } : {}),
      });
    } else {
      this.change({ [group.countryId]: country ?? r.pick(countries as string[][])[0]!, [group.cityId]: "", ...(group.stateId ? { [group.stateId]: "" } : {}) });
      this.change({ [group.cityId]: wild && r.chance(0.5) ? noiseText(r, 30) : r.pick(FOREIGN_CITIES) });
      if (has(group.stateId)) this.change({ [group.stateId!]: r.chance(0.5) ? DOES_NOT_APPLY : "Comunidad de Madrid" });
    }
    if (has(group.streetId)) this.change({ [group.streetId!]: wild && r.chance(0.5) ? noiseText(r, 110) : r.pick(STREETS) });
  }

  /** Adds other jobs, trips, or people, or takes them all out. */
  private repeat(listId: string) {
    const { r } = this;
    const group = repeatGroup(listId)!;
    const entries: RepeatEntry[] = [];
    const planned = this.plan[listId] === undefined ? undefined : Math.min(Number(this.plan[listId]), group.max);
    for (let count = planned ?? (r.chance(0.5) ? r.int(1, Math.min(3, group.max)) : 0); count > 0; count -= 1) {
      const other = new Traveler(r, this.wild);
      other.birth = this.birth;
      other.answers = entryAnswers(group, this.answers, {});
      for (const screen of repeatUi(listId).screens) {
        for (const id of screen.fields) {
          const open = entryFields(listId, screen, other.answers);
          const field = open.find((item) => item.id === id);
          if (field && !hiddenScreenFields(screen.id, other.answers).has(id)) other.answer(screen, field, open, false);
        }
        if (screen.id === "previous-workplace" && other.answers.previousJobKind === "employed" && r.chance(0.2)) other.change(supervisorUnknownAnswers(true));
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const fields = entryFields(listId, screen, other.answers);
          const merged = screenAnswers(screen, fields, other.answers);
          const issues = screenIssues(fields, merged);
          other.answers = merged;
          if (issues.length === 0) {
            this.seen.push(readScreen(screen, fields, merged, true));
            break;
          }
          if (attempt === 7) this.stuck.push(`${listId} ${issues[0]!.id}: ${issues[0]!.message}`);
          for (const { id } of issues) {
            if (String(merged[id] ?? "").trim()) this.rejected.push({ id, value: merged[id]! });
            const place = PLACE_GROUPS.find((item) => [item.cityId, item.stateId, item.streetId].includes(id));
            // Nothing ends after a start of today, so people look at both dates.
            const start = fields.find((field) => field.id === id.replace(/End$/, "Start") && field.id !== id);
            if (start) other.answer(screen, start, fields, true);
            if (place) other.place(place.id, fields, true);
            else other.answer(screen, fields.find((field) => field.id === id)!, fields, true);
          }
        }
      }
      entries.push(Object.fromEntries(group.fields.filter((id) => id in other.saved || String(other.answers[id] ?? "")).map((id) => [id, other.answers[id] ?? ""])));
    }
    this.change({ [listId]: writeEntries(entries) });
  }

  /** One control of the screen. Returns false when there is nothing to do on it. */
  private answer(screen: DossierScreen, field: Ds160Field, fields: Ds160Field[], safe: boolean) {
    const { r } = this;
    if (field.type === "repeat") return this.repeat(field.id);
    const group = PLACE_GROUPS.find((item) => item.countryId === field.id);
    if (group) return this.place(group.id, fields, safe);
    if (PLACE_GROUPS.some((item) => [item.cityId, item.stateId, item.streetId].includes(field.id))) return;
    // Having social media is said with an account, and not with a box.
    if (field.id === "usesSocialMedia" && this.plan.usesSocialMedia === "yes") return this.change({ socialInstagram: "ana.perez" });
    const toggle = toggleFor(screen, field.id, this.answers);
    const planned = this.plan[field.id];
    if (toggle && planned !== undefined) return this.change({ [field.id]: toggleValue(toggle, planned === toggle.checked) });
    if (planned !== undefined && optionsFor(field, screen.id, this.answers).some((option) => option.value === planned)) return this.change({ [field.id]: planned });
    if (toggle) {
      if (r.chance(0.3) || (toggle.explicit && safe)) this.change({ [field.id]: toggle.checked });
      return;
    }
    if (safe && field.id === "lastStayDays") this.change({ lastStayPeriod: "days" });
    const mayLeaveOut = field.id === "monthlyIncome" ? isStudent(this.answers) : field.doesNotApply;
    if (!safe && field.doesNotKnow && !parentForScreen(screen.id) && screen.id !== "previous-workplace" && r.chance(0.25)) return this.change({ [field.id]: DO_NOT_KNOW });
    if (!safe && mayLeaveOut && !field.blankDoesNotApply && r.chance(0.25)) return this.change({ [field.id]: DOES_NOT_APPLY });
    if (!safe && !field.required && !field.doesNotApply && !field.doesNotKnow && r.chance(0.5)) return;
    this.change({ [field.id]: (this.wild && !safe && r.chance(0.5) ? noise(r, field) : undefined) ?? this.value(field, safe, screen.id) });
  }

  private choose(screen: DossierScreen, fields: Ds160Field[]) {
    const { r, plan } = this;
    const does = (key: string, chance: number) => (plan[key] === undefined ? r.chance(chance) : plan[key] === "yes");
    if (screen.id === "us-history") {
      this.change((US_HISTORY_OPTIONS.find((option) => option.value === plan.US_HISTORY) ?? r.pick(US_HISTORY_OPTIONS)).answers);
      if (this.answers.beenToUs === "yes" && does("NEVER_HAD_VISA", 0.1)) this.change({ hadUsVisa: "no" });
    }
    if (screen.id === "relatives") this.change((RELATIVES_OPTIONS.find((option) => option.value === plan.RELATIVES) ?? r.pick(RELATIVES_OPTIONS)).answers);
    if (screen.id === "home") {
      if (does("OTHER_MAIL", 0.2)) this.change({ mailingSame: "no" });
      else if (plan.OTHER_MAIL) this.change({ mailingSame: "yes" });
    }
    const parent = parentForScreen(screen.id);
    if (parent) {
      const key = `UNKNOWN_${parent.toUpperCase()}`;
      if (does(key, 0.1)) this.change(parentUnknownAnswers(parent, true));
      else if (plan[key] && isParentUnknown(parent, this.answers)) this.change(parentUnknownAnswers(parent, false));
    }
    if (screen.id === "previous-workplace" && this.answers.previousJobKind === "employed" && does("UNKNOWN_BOSS", 0.2)) this.change(supervisorUnknownAnswers(true));
    if (screen.checklistNone && checklistItems(fields).some((item) => item.id in plan)) {
      const items = checklistItems(fields);
      for (const item of items) if ((plan[item.id] === "yes") !== (this.answers[item.id] === "yes")) this.change(checklistPatch(items, this.answers, item.id, plan[item.id] === "yes"));
      if (items.every((item) => plan[item.id] !== "yes")) this.change(Object.fromEntries(items.map((item) => [item.id, "no"])));
    } else if (screen.checklistNone) {
      const items = checklistItems(fields);
      if (r.chance(0.8)) this.change(Object.fromEntries(items.map((item) => [item.id, "no"])));
      else for (let i = r.int(1, 3); i > 0; i -= 1) this.change(checklistPatch(items, this.answers, r.pick(items).id, true));
    }
  }

  private step(chapterId: string, screenId: string): WizardStep | undefined {
    return wizardSteps(chapterId, clientFieldsForChapter(chapterId, this.answers)).find((item) => item.screen.id === screenId);
  }

  /** Answers a screen and presses Continue until it lets the traveler go on. */
  visit(chapterId: string, screenId: string, onlyMissing: boolean) {
    const first = this.step(chapterId, screenId);
    if (!first) return;
    this.screens.push(screenId);
    if (!onlyMissing) this.choose(first.screen, first.fields);
    const asked = new Set<string>();
    for (;;) {
      const step = this.step(chapterId, screenId);
      if (!step) return;
      const hidden = hiddenScreenFields(screenId, this.answers);
      const next = step.fields.find(
        (field) =>
          !asked.has(field.id) &&
          !hidden.has(field.id) &&
          !(step.screen.checklistNone && field.type === "yesno") &&
          (!onlyMissing || !String(this.answers[field.id] ?? "").trim()),
      );
      if (!next) break;
      asked.add(next.id);
      this.answer(step.screen, next, step.fields, onlyMissing);
    }
    if (screenId === "home" && this.answers.mailingSame === "no" && (!onlyMissing || !this.answers.mailingStreet)) {
      this.place("mailing", this.step(chapterId, screenId)!.fields);
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const step = this.step(chapterId, screenId);
      if (!step) return;
      const merged = screenAnswers(step.screen, step.fields, this.answers);
      const issues = screenIssues(step.fields, merged);
      if (issues.length === 0) {
        this.answers = merged;
        this.seen.push(readScreen(step.screen, this.step(chapterId, screenId)?.fields ?? [], merged));
        Object.assign(this.saved, merged);
        return;
      }
      const hidden = hiddenScreenFields(screenId, this.answers);
      for (const { id } of issues) {
        const value = this.answers[id];
        // A relative who was the spouse of someone now divorced has to be told again, and a repeated date is a mistake.
        const fair = id === "otherUsVisits" || (repeatGroup(id) && readEntries(repeatGroup(id)!, value).some((entry) => Object.entries(entry).some(([key, said]) => key.endsWith("Relationship") && said === "")));
        // What was fine before a change of plans is not a good answer refused.
        const old = onlyMissing && attempt <= 1 && (this.correcting || Object.keys(this.plan).length > 0);
        if (value !== undefined && value !== null && String(value).trim() && !fair && !old) this.rejected.push({ id, value });
      }
      for (const issue of issues) {
        const field = step.fields.find((item) => item.id === issue.id)!;
        if (attempt === 7) this.stuck.push(`${screenId}: ${issue.id} (${hidden.has(issue.id) ? "hidden" : issue.message})`);
        if (screenId === "us-history" || screenId === "relatives") this.choose(step.screen, step.fields);
        const group = PLACE_GROUPS.find((item) => [item.cityId, item.stateId, item.streetId, item.countryId].includes(issue.id));
        if (group) this.place(group.id, step.fields, true);
        else if (step.screen.checklistNone && field.type === "yesno") this.change({ [field.id]: "no" });
        else this.answer(step.screen, field, step.fields, true);
      }
    }
  }

  /** Goes back to change only this, and then answers what the page asks for. */
  rethink(chapterId: string, screenId: string, change: Plan) {
    if (change.AGE) this.birth = bogotaNow() - AGES[change.AGE]! * 365.25 * DAY - 40 * DAY;
    const step = this.step(chapterId, screenId);
    if (!step) return;
    if ((step.screen.checklistNone && checklistItems(step.fields).some((item) => item.id in change)) || Object.keys(change).some((key) => SITUATIONS[key] === screenId)) this.choose(step.screen, step.fields);
    for (const field of step.fields) if (field.id in change && !hiddenScreenFields(screenId, this.answers).has(field.id) && !(step.screen.checklistNone && field.type === "yesno")) this.answer(step.screen, field, step.fields, false);
    if ("LIVES_IN" in change && screenId === "home") this.place("home", step.fields);
    for (const [key, id] of [["JOB_START", "jobStartDate"], ["VISA_ISSUED", "visaIssueDate"], ["AGE", "birthDate"], ["NATIONALITY", "nationality"]] as const) {
      if (key in change && step.fields.some((field) => field.id === id)) this.change({ [id]: this.value(US_B1B2_DS160_SCHEMA.fields.find((field) => field.id === id)!, true) });
    }
    this.visit(chapterId, screenId, true);
  }

  /** Opens a screen the review pointed at and fixes what it refuses, other jobs and trips included. */
  correct(chapterId: string, screenId: string) {
    for (const field of this.step(chapterId, screenId)?.fields ?? []) {
      if (field.type === "repeat" && this.doubts().some((doubt) => doubt.id.startsWith(`${field.id} `))) this.repeat(field.id);
    }
    this.correcting = true;
    this.visit(chapterId, screenId, true);
    this.correcting = false;
  }

  /** What the page would refuse if the traveler opened every screen again. */
  doubts(): Array<{ id: string; message: string; chapter: string; screen: string }> {
    return this.all().flatMap(([chapter, screenId]) => {
      const step = this.step(chapter, screenId)!;
      const at = { chapter, screen: screenId };
      const own = screenIssues(step.fields, screenAnswers(step.screen, step.fields, this.answers)).map((issue) => ({ ...issue, ...at }));
      const inside = step.fields.filter((field) => field.type === "repeat").flatMap((field) => {
        const group = repeatGroup(field.id)!;
        return readEntries(group, this.answers[field.id]).flatMap((entry) => {
          const answers = entryAnswers(group, this.answers, entry);
          return repeatUi(field.id).screens.flatMap((screen) => screenIssues(entryFields(field.id, screen, answers), answers).map((issue) => ({ id: `${field.id} ${issue.id}`, message: issue.message, ...at })));
        });
      });
      const hidden = hiddenScreenFields(screenId, this.answers);
      const gone = step.fields
        .filter((field) => field.type === "select" && !hidden.has(field.id) && String(this.answers[field.id] ?? "") && !optionsFor(field, screenId, this.answers).some((option) => option.value === this.answers[field.id]))
        .map((field) => ({ id: field.id, message: `${String(this.answers[field.id])} is not offered any more`, ...at }));
      return [...own, ...inside, ...gone];
    });
  }

  all() {
    return clientChapters().flatMap((chapter) => wizardSteps(chapter.id, clientFieldsForChapter(chapter.id, this.answers)).map((step) => [chapter.id, step.screen.id] as const));
  }

  walk() {
    const done = new Set<string>();
    for (;;) {
      const next = this.all().find(([, screen]) => !done.has(screen));
      if (!next) return;
      done.add(next[1]);
      this.visit(next[0], next[1], false);
    }
  }
}

/** What people do with what the review finds, until it lets them finish. */
function review(traveler: Traveler, prefill: Ds160Answers) {
  for (let round = 0; round < 60; round += 1) {
    const answers = mergeAnswers(prefill, traveler.saved);
    // The review stops answers that contradict each other, and people go and correct one.
    const stopped = evaluateDs160Coherence({ ds160: answers }).filter((flag) => flag.severity === "roja").map((flag) => flag.ruleId);
    const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers).map((field) => field.id);
    const doubts = traveler.doubts();
    if (stopped.length + missing.length + doubts.length === 0) return;
    if (round === 59) {
      traveler.stuck.push(`review never settles: ${[...stopped, ...missing, ...doubts.map((doubt) => doubt.id)].join(", ")}`);
      return;
    }
    if (stopped.includes("payer_employer_without_job")) traveler.change({ payer: "self" });
    // That one is true: they renew it.
    if (stopped.some((rule) => rule.startsWith("passport_expire"))) traveler.change({ passportExpiryDate: daysFromNow(3600), arrivalDate: daysFromNow(60), ...(traveler.answers.tripEndDate ? { tripEndDate: daysFromNow(70) } : {}) });
    if (stopped.includes("partner_in_us_missing")) traveler.change(RELATIVES_OPTIONS.find((option) => option.value === "close")!.answers);
    if (missing.length > 0) {
      const target = traveler
        .all()
        .find(([chapter, screen]) => wizardSteps(chapter, clientFieldsForChapter(chapter, traveler.answers)).find((step) => step.screen.id === screen)!.fields.some((field) => field.id === missing[0]));
      if (!target) {
        traveler.stuck.push(`review: ${missing[0]} (no screen)`);
        return;
      }
      traveler.visit(target[0], target[1], true);
      continue;
    }
    // Everything the page would refuse today has to be told here, because nobody goes back to look.
    if (stopped.length === 0) traveler.stuck.push(...doubts.map((doubt) => `unnoticed ${doubt.id}: ${doubt.message}`));
    for (const [screen, chapter] of new Map(doubts.map((doubt) => [doubt.screen, doubt.chapter]))) traveler.correct(chapter, screen);
  }
}

export function simulateTraveler(seed: number, wild = false): Simulation {
  const r = random(seed);
  const traveler = new Traveler(r, wild);
  const scanner: ScanAnswers | null = r.chance(0.7)
    ? {
        purpose: r.pick(["tourism", "family", "business", "shopping_med"] as const),
        durationDays: r.pick([5, 12, 25, 60]),
        companion: r.pick(["solo", "partner", "family"] as const),
        occupation: r.pick(["employed", "freelance", "business", "student_other"] as const),
        funding: r.pick(["self", "family_co", "employer", "host_us"] as const),
        visaHistory: r.pick(["first", "renewal", "refused"] as const),
      } as ScanAnswers
    : null;
  const passport = r.chance(0.6)
    ? { surnames: "RODRIGUEZ GOMEZ", givenNames: "ANA MARIA", passportNumber: "AO123456", nationality: "COL", birthDate: "1990-04-12", sex: "F" as const, expiryDate: daysFromNow(r.int(200, 3600)), issuingState: "COL" }
    : null;
  const prefill = mergeAnswers(prefillFromMrz(passport), prefillFromScanner(scanner));
  traveler.answers = { ...prefill };
  traveler.walk();

  // Going back to change an answer is where old answers get left behind.
  for (let changes = r.chance(0.6) ? r.int(1, 5) : 0; changes > 0; changes -= 1) {
    const [chapter, screen] = r.pick(traveler.all());
    traveler.visit(chapter, screen, false);
  }

  review(traveler, prefill);
  return {
    seed,
    scanner,
    answers: mergeAnswers(prefill, traveler.saved),
    saved: traveler.saved,
    rejected: traveler.rejected,
    stuck: traveler.stuck,
    screens: traveler.screens,
    seen: traveler.seen,
  };
}

/**
 * Someone who answers exactly this, when the page offers it. Every later plan is a change of mind:
 * the traveler goes back only to the screens where the answer is different.
 */
export function planTraveler(seed: number, plan: Plan, ...changes: Plan[]) {
  const r = random(seed);
  const traveler = new Traveler(r, false, plan);
  const birthDate = iso(traveler["birth"]);
  const scanner = plan.DIAGNOSIS === "yes"
    ? ({
        purpose: plan.tripPurpose ?? "tourism",
        durationDays: 12,
        companion: r.pick(["solo", "partner", "family"] as const),
        occupation: r.pick(["employed", "freelance", "business", "student_other"] as const),
        funding: r.pick(["self", "family_co", "employer", "host_us"] as const),
        visaHistory: r.pick(["first", "renewal", "refused"] as const),
      } as ScanAnswers)
    : null;
  const passport = plan.PASSPORT === "yes"
    ? { surnames: "RODRIGUEZ GOMEZ", givenNames: "ANA MARIA", passportNumber: "AO123456", nationality: "COL", birthDate, sex: "F" as const, expiryDate: daysFromNow(1500), issuingState: "COL" }
    : null;
  const prefill = mergeAnswers(prefillFromMrz(passport), prefillFromScanner(scanner));
  traveler.answers = { ...prefill };
  traveler.walk();
  const moments: Ds160Answers[] = [mergeAnswers(prefill, traveler.saved)];
  for (const change of changes) {
    const screens = traveler.all().filter(([chapter, screen]) => screenHas(chapter, screen, Object.keys(change)));
    traveler.plan = { ...traveler.plan, ...change };
    for (const [chapter, screen] of screens) traveler.rethink(chapter, screen, change);
    moments.push(mergeAnswers(prefill, traveler.saved));
  }
  review(traveler, prefill);
  return { answers: mergeAnswers(prefill, traveler.saved), rejected: traveler.rejected, stuck: traveler.stuck, seen: traveler.seen, moments };
}

const SITUATIONS: Record<string, string> = {
  US_HISTORY: "us-history", NEVER_HAD_VISA: "us-history", RELATIVES: "relatives", OTHER_MAIL: "home", LIVES_IN: "home",
  UNKNOWN_FATHER: "father", UNKNOWN_MOTHER: "mother", UNKNOWN_BOSS: "previous-workplace",
};

function screenHas(chapter: string, screenId: string, keys: string[]): boolean {
  const fields = screensForChapter(chapter).find((screen) => screen.id === screenId)!.fields;
  return keys.some((key) => SITUATIONS[key] === screenId || fields.includes(key) || (key === "JOB_START" && fields.includes("jobStartDate")) || (key === "VISA_ISSUED" && fields.includes("visaIssueDate")) || (key === "AGE" && fields.includes("birthDate")) || (key === "NATIONALITY" && fields.includes("nationality")));
}
