import { SOCIAL_FIELD_IDS } from "@/lib/expediente/screens";
import { hadNoBoss, isWorking } from "@/lib/expediente/work";
import { usStateName } from "@/lib/geo/us-states";
import { formatCeacPhone, formatCeacStreet, formatCeacText, formatCeacPlace, formatCeacValue } from "@/lib/ds160/format";
import { boxFor, boxRule, boxText, withoutDots } from "@/lib/ds160/limits";
import { englishText, spanishText } from "@/lib/ds160/translate";
import countryNamesEn from "@/lib/geo/country-names-en.json";
import { LANGUAGES } from "@/lib/geo/languages";
import { appliesToEntry, entryAnswers, entryFieldId, readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers, Ds160Field, Ds160Schema } from "@/lib/visa-engine/ds160/types";
import { isDoesNotApplyValue, isDoNotKnowValue } from "@/lib/visa-engine/ds160/validate";
import { isFieldVisible } from "@/lib/visa-engine/mapping";

export const CEAC_PAGE_IDS = [
  "personal-1",
  "personal-2",
  "travel",
  "travel-companions",
  "previous-us-travel",
  "address-phone",
  "passport",
  "us-contact",
  "family",
  "present-work",
  "previous-work",
  "security",
  "sign-submit",
] as const;

export type CeacPageId = (typeof CEAC_PAGE_IDS)[number];

export interface CeacPageDefinition {
  id: CeacPageId;
  titleEn: string;
  titleEs: string;
}

export interface CeacFieldRow {
  id: string;
  ceacPageId: CeacPageId;
  ceacLabelEn: string;
  helperEs: string;
  valueEn: string;
  copiedHintEs: string;
  /** What the traveler wrote. Without a value in English it still has to be translated. */
  sourceEs?: string;
}

export interface CeacPagePayload {
  id: CeacPageId;
  titleEn: string;
  titleEs: string;
  fields: CeacFieldRow[];
}

export const CEAC_PAGES: CeacPageDefinition[] = [
  { id: "personal-1", titleEn: "Personal Information 1", titleEs: "Información personal 1" },
  { id: "personal-2", titleEn: "Personal Information 2", titleEs: "Información personal 2" },
  { id: "travel", titleEn: "Travel Information", titleEs: "Información del viaje" },
  { id: "travel-companions", titleEn: "Travel Companions Information", titleEs: "Acompañantes de viaje" },
  { id: "previous-us-travel", titleEn: "Previous U.S. Travel Information", titleEs: "Viajes anteriores a EE. UU." },
  { id: "address-phone", titleEn: "Address and Phone Information", titleEs: "Dirección y teléfono" },
  { id: "passport", titleEn: "Passport Information", titleEs: "Información del pasaporte" },
  { id: "us-contact", titleEn: "U.S. Point of Contact Information", titleEs: "Contacto en EE. UU." },
  { id: "family", titleEn: "Family Information: Relatives", titleEs: "Familia: parientes" },
  { id: "present-work", titleEn: "Present Work/Education/Training Information", titleEs: "Trabajo, estudio o formación actual" },
  { id: "previous-work", titleEn: "Previous Work/Education/Training Information", titleEs: "Trabajo, estudio o formación anteriores" },
  { id: "security", titleEn: "Security and Background", titleEs: "Seguridad y antecedentes" },
  { id: "sign-submit", titleEn: "Sign and Submit / Preparer of Application", titleEs: "Firma y envío / Preparador" },
];

const PERSONAL_2_FIELD_IDS = new Set([
  "nationality",
  "hasOtherNationality",
  "otherNationality",
  "otherPassport",
  "otherPassportNumber",
  "nationalId",
  "permanentResidentElsewhere",
  "permanentResidenceCountry",
]);

const PREVIOUS_WORK_FIELD_IDS = new Set([
  "previouslyEmployed",
  "previousEmployer",
  "previousEmployerCountry",
  "previousEmployerStreet",
  "previousEmployerCity",
  "previousEmployerState",
  "previousEmployerPostal",
  "previousEmployerPhone",
  "previousJobTitle",
  "previousSupervisor",
  "previousSupervisorSurnames",
  "previousJobStart",
  "previousJobEnd",
  "previousJobDuties",
  "otherPreviousJobs",
  "attendedSchool",
  "schoolName",
  "schoolCourse",
  "schoolStart",
  "schoolEnd",
  "schoolCountry",
  "schoolStreet",
  "schoolCity",
  "schoolState",
  "schoolPostal",
  "otherSchools",
  "traveledAbroad",
  "countriesVisited",
  "languages",
  "militaryService",
  "militaryCountry",
  "militaryBranch",
  "militaryRank",
  "militarySpecialty",
  "militaryStart",
  "militaryEnd",
  "organizationMember",
  "organizationNames",
  "clanMember",
  "clanName",
  "specialSkills",
  "specialSkillsExplain",
  "paramilitary",
  "paramilitaryExplain",
]);

const OPTIONAL_FIELD_IDS = new Set(["arrivalFlight", "departureFlight"]);

const SCHEMA_PAGE_TO_CEAC: Record<string, CeacPageId> = {
  "personal-1": "personal-1",
  travel: "travel",
  "travel-companions": "travel-companions",
  "previous-us-travel": "previous-us-travel",
  "address-phone": "address-phone",
  passport: "passport",
  "us-contact": "us-contact",
  family: "family",
  "work-education": "present-work",
  "security-1": "security",
  "security-2": "security",
  "security-3": "security",
  "security-4": "security",
  "security-5": "security",
};

const RELATIVE_STATUS_EN: Record<string, string> = {
  citizen: "U.S. CITIZEN",
  lpr: "U.S. LEGAL PERMANENT RESIDENT",
  nonimmigrant: "NONIMMIGRANT",
  other: "OTHER/I DON'T KNOW",
};

/** CEAC asks for the purpose in two lists: this one, and then the visa. */
const VISITOR_PURPOSE = "TEMP. BUSINESS OR PLEASURE VISITOR (B)";
const VISITOR_VISA = "BUSINESS OR TOURISM (TEMPORARY VISITOR) (B1/B2)";

export const CEAC_OPTION_EN: Record<string, Record<string, string>> = {
  sex: { M: "MALE", F: "FEMALE" },
  usesSocialMedia: { no: "NONE" },
  maritalStatus: {
    single: "SINGLE",
    married: "MARRIED",
    common_law: "COMMON LAW MARRIAGE",
    divorced: "DIVORCED",
    widowed: "WIDOWED",
    separated: "LEGALLY SEPARATED",
  },
  tripPurpose: {
    tourism: VISITOR_PURPOSE,
    family: VISITOR_PURPOSE,
    shopping_med: VISITOR_PURPOSE,
    business: VISITOR_PURPOSE,
  },
  payer: {
    self: "SELF",
    family_co: "OTHER PERSON",
    host_us: "OTHER PERSON",
    employer: "PRESENT EMPLOYER",
    company: "OTHER COMPANY/ORGANIZATION",
    other: "OTHER PERSON",
  },
  payerRelationship: {
    spouse: "SPOUSE",
    child: "CHILD",
    parent: "PARENT",
    relative: "OTHER RELATIVE",
    friend: "FRIEND",
    other: "OTHER",
  },
  companionRelationship: {
    spouse: "SPOUSE",
    child: "CHILD",
    parent: "PARENT",
    relative: "OTHER RELATIVE",
    friend: "FRIEND",
    other: "OTHER",
  },
  usContactRelationship: {
    relative: "RELATIVE",
    friend: "FRIEND",
    employer: "EMPLOYER",
    hotel: "OTHER",
    other: "OTHER",
  },
  relativeRelationship: { sibling: "SIBLING", child: "CHILD", spouse: "SPOUSE", fiance: "FIANCÉ/FIANCÉE" },
  spouseSameAddress: { yes: "SAME AS HOME ADDRESS", no: "OTHER (SPECIFY ADDRESS)" },
  relativeStatus: RELATIVE_STATUS_EN,
  fatherStatus: RELATIVE_STATUS_EN,
  motherStatus: RELATIVE_STATUS_EN,
  // For someone who works, occupationArea gives the value and this row is not shown.
  workStatus: {
    employed: "OTHER",
    freelance: "OTHER",
    business: "OTHER",
    student: "STUDENT",
    retired: "RETIRED",
    homemaker: "HOMEMAKER",
    unemployed: "NOT EMPLOYED",
  },
  militaryBranch: {
    army: "ARMY",
    navy: "NAVY",
    marines: "MARINE CORPS",
    air_force: "AIR FORCE",
    police: "NATIONAL POLICE",
    other: "OTHER",
  },
  occupationArea: {
    business: "BUSINESS",
    agriculture: "AGRICULTURE",
    artist: "ARTIST/PERFORMER",
    culinary: "CULINARY/FOOD SERVICES",
    communications: "COMMUNICATIONS",
    legal: "LEGAL PROFESSION",
    education: "EDUCATION",
    government: "GOVERNMENT",
    religious: "RELIGIOUS VOCATION",
    engineering: "ENGINEERING",
    research: "RESEARCH",
    military: "MILITARY",
    medical: "MEDICAL/HEALTH",
    computer: "COMPUTER SCIENCE",
    social_science: "SOCIAL SCIENCE",
    natural_science: "NATURAL SCIENCE",
    physical_science: "PHYSICAL SCIENCES",
    other: "OTHER",
  },
};

export const PREPARER_ASSISTED_QUESTION = "Did anyone assist you in filling out this application?";
export const PREPARER_ORGANIZATION = "VISTOLY";
export const PREPARER_RELATIONSHIP = "TRAVEL / VISA ASSISTANCE PLATFORM";
export const PREPARER_HONESTY_ES =
  "CEAC pregunta si alguien te ayudó a llenar el formulario. La respuesta honesta es SÍ: Vistoly preparó los valores. Marcar NO sería una declaración falsa.";

export const COPIED_HINT_ES = "Copia este valor exactamente en CEAC.";

function resolveCeacPageId(field: Ds160Field): CeacPageId | null {
  if (field.mapsTo.ceacPage === "photo") return null;
  if (PERSONAL_2_FIELD_IDS.has(field.id)) return "personal-2";
  if (PREVIOUS_WORK_FIELD_IDS.has(field.id)) return "previous-work";
  return SCHEMA_PAGE_TO_CEAC[field.mapsTo.ceacPage] ?? null;
}

function optionEnglish(field: Ds160Field, raw: string): string | null {
  const mapped = CEAC_OPTION_EN[field.id]?.[raw];
  return mapped ?? null;
}

const COUNTRY_NAMES_EN: Record<string, string> = countryNamesEn;
/** Country answers are stored as codes; CEAC lists countries by their English name. */
const COUNTRY_VALUE_FIELD = /(Country|ationality|countriesVisited)$/;
/** Places Colombians write in Spanish. */
const PLACE_VALUE_FIELD = /^(us|usContact|arrival|departure|payer|spouseAddress)(City|State)$|^visitPlaces$/;
const PLACE_NAMES_EN: Array<[RegExp, string]> = [
  [/\bNUEVA YORK\b/g, "NEW YORK"],
  [/\bNUEVA JERSEY\b/g, "NEW JERSEY"],
  [/\bNUEVA ORLEANS\b/g, "NEW ORLEANS"],
  [/\bNUEVO MEXICO\b/g, "NEW MEXICO"],
  [/\bFILADELFIA\b/g, "PHILADELPHIA"],
  [/\bPENSILVANIA\b/g, "PENNSYLVANIA"],
  [/\bCAROLINA DEL NORTE\b/g, "NORTH CAROLINA"],
  [/\bCAROLINA DEL SUR\b/g, "SOUTH CAROLINA"],
  [/\bLUISIANA\b/g, "LOUISIANA"],
  [/\bHAWAI\b/g, "HAWAII"],
];
const STREET_FIELD = /Street$|^(payer|spouse)Address$/;
const PLACE_FIELD = /(City|State)$/;
/** Numbers people write with spaces or dots that the DS-160 takes without them. */
const PLAIN_NUMBER_FIELDS = new Set(["passportNumber", "nationalId", "otherPassportNumber", "lostPassportNumber"]);
const US_STATE_VALUE_FIELDS = new Set(["usState", "usContactState", "usDriverLicenseState"]);

export function ceacValueForField(field: Ds160Field, answers: Ds160Answers): string {
  const saved = answers[field.id];
  const raw = field.assumed !== undefined && (saved === null || saved === undefined || saved === "") ? field.assumed : saved;
  if (field.blankDoesNotApply && (raw === null || raw === undefined || String(raw).trim() === "")) return "DOES NOT APPLY";
  if (raw === null || raw === undefined) return "";
  if (field.verbatim && !isDoesNotApplyValue(raw)) return String(raw).trim();
  if (typeof raw === "string" && COUNTRY_VALUE_FIELD.test(field.id)) {
    const names = raw.split(",").map((code) => COUNTRY_NAMES_EN[code.trim()] ?? code.trim());
    return formatCeacText(names.join(", "));
  }
  if (field.id === "languages" && typeof raw === "string") {
    const names = raw.split(",").map((name) => LANGUAGES.find(([es]) => es === name.trim())?.[1] ?? name.trim());
    return formatCeacText(names.join(", "));
  }
  if (US_STATE_VALUE_FIELDS.has(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw) && !isDoNotKnowValue(raw)) {
    return formatCeacText(usStateName(raw));
  }
  if (PLACE_VALUE_FIELD.test(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw)) {
    const text = PLACE_NAMES_EN.reduce((current, [spanish, english]) => current.replace(spanish, english), formatCeacText(raw));
    return field.id === "visitPlaces" ? text : formatCeacPlace(withoutDots(text)).text;
  }
  if (PLACE_FIELD.test(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw)) return formatCeacPlace(withoutDots(formatCeacText(raw))).text;
  if (STREET_FIELD.test(field.id) && typeof raw === "string") return formatCeacStreet(raw).lines[0] ?? "";
  if (field.id === "otherPhones" && typeof raw === "string") return raw.split(",").map(formatCeacPhone).filter(Boolean).join(", ");
  if (PLAIN_NUMBER_FIELDS.has(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw) && !isDoNotKnowValue(raw)) {
    return formatCeacText(raw).replace(/[^A-Z0-9]/g, "");
  }
  if (field.id === "marriageEndHow" && answers.maritalStatus === "separated") return "LEGAL SEPARATION";
  // CEAC takes the place of a partner's address from a list that also has this choice.
  if (field.id === "spouseSameAddress" && raw === "no" && answers.spouseAddressUnknown === "yes") return "DO NOT KNOW";
  if (field.type === "email" && typeof raw === "string" && !isDoesNotApplyValue(raw)) {
    return raw.trim().toUpperCase();
  }
  if (typeof raw === "string") {
    const option = optionEnglish(field, raw);
    if (option) return option;
    if (raw === "DO_NOT_KNOW" || raw === "do_not_know") return "DO NOT KNOW";
    if (raw === "does_not_apply" || raw === "DOES_NOT_APPLY") {
      return field.doesNotKnow ? "DO NOT KNOW" : "DOES NOT APPLY";
    }
  }
  const box = boxFor(field.id, answers);
  const rule = typeof raw === "string" ? boxRule(box) : null;
  // Names are official, so a long one goes in up to where it fits instead of being rewritten.
  if (rule) return boxText(box, String(raw)).slice(0, rule.max).trim();
  return formatCeacValue(raw, { type: field.type, maxLength: field.maxLength });
}

const SOCIAL_PROFILE_URL: Record<string, string> = {
  socialInstagram: "instagram.com/",
  socialFacebook: "facebook.com/",
  socialTikTok: "tiktok.com/@",
  socialX: "x.com/",
};

/** CEAC has asked for the user name and for the link to the profile, so the guide gives both. */
function socialLinkHelp(fieldId: string, answers: Ds160Answers): string | null {
  const base = SOCIAL_PROFILE_URL[fieldId];
  const user = String(answers[fieldId] ?? "").trim().replace(/^@/, "");
  return base && /^[\w.-]+$/.test(user) ? `Si te pide el enlace: https://www.${base}${user}` : null;
}

function longNameHelp(field: Ds160Field, answers: Ds160Answers): string | null {
  const box = boxFor(field.id, answers);
  const rule = boxRule(box);
  const raw = answers[field.id];
  if ((rule?.signs !== "name" && box === field.id) || !rule || typeof raw !== "string" || boxText(box, raw).length <= rule.max) return null;
  return "El nombre no cabe completo en el formulario. Escríbelo hasta donde alcance.";
}

function rowForField(field: Ds160Field, pageId: CeacPageId, answers: Ds160Answers, key = field.id): CeacFieldRow {
  const sourceEs = spanishText(field, answers);
  return {
    id: field.id,
    ceacPageId: pageId,
    ceacLabelEn: field.mapsTo.ds160,
    helperEs: longNameHelp(field, answers) ?? socialLinkHelp(field.id, answers) ?? field.helpEs,
    valueEn: sourceEs ? boxText(field.id, englishText(field, answers, key) ?? "") : ceacValueForField(field, answers),
    copiedHintEs: COPIED_HINT_ES,
    ...(sourceEs ? { sourceEs } : {}),
  };
}

export function preparerFieldRows(): CeacFieldRow[] {
  return [
    {
      id: "preparerAssisted",
      ceacPageId: "sign-submit",
      ceacLabelEn: PREPARER_ASSISTED_QUESTION,
      helperEs: PREPARER_HONESTY_ES,
      valueEn: "YES",
      copiedHintEs: COPIED_HINT_ES,
    },
    {
      id: "preparerOrganization",
      ceacPageId: "sign-submit",
      ceacLabelEn: "Organization Name",
      helperEs: "Declara a Vistoly como la organización que te asistió.",
      valueEn: PREPARER_ORGANIZATION,
      copiedHintEs: COPIED_HINT_ES,
    },
    {
      id: "preparerRelationship",
      ceacPageId: "sign-submit",
      ceacLabelEn: "Relationship to You",
      helperEs: "Describe la relación con honestidad: plataforma de asistencia de viaje y visa.",
      valueEn: PREPARER_RELATIONSHIP,
      copiedHintEs: COPIED_HINT_ES,
    },
  ];
}

type ExtraRow = { id: string; label: string; value: string; helperEs?: string };

const DOES_NOT_APPLY_EN = "DOES NOT APPLY";

/** Boxes CEAC shows that need no question, because the answer is fixed or already given elsewhere. */
function extraRows(fieldId: string, answers: Ds160Answers): { before?: ExtraRow[]; after?: ExtraRow[] } {
  const digits = (id: string) =>
    (answers.hasUsNumbers === "yes" && String(answers[id] ?? "").replace(/\D/g, "")) || DOES_NOT_APPLY_EN;
  const days = (id: string): ExtraRow => ({ id, label: "Time period", value: "DAY(S)", helperEs: "Elige esta opción en la lista de al lado." });
  if (STREET_FIELD.test(fieldId)) {
    const { lines, cut } = formatCeacStreet(String(answers[fieldId] ?? ""));
    if (!lines[1]) return {};
    const helperEs = cut ? "La dirección es muy larga y no cupo completa. Revísala." : "Tu dirección no cabe en una sola línea.";
    return { after: [{ id: `${fieldId}2`, label: "Street Address (Line 2)", value: lines[1], helperEs }] };
  }
  switch (fieldId) {
    case "tripPurpose":
      return { after: [{ id: "tripPurposeVisa", label: "Specify", value: VISITOR_VISA, helperEs: "Elige la opción que termina en (B1/B2)." }] };
    case "stayLengthDays":
      return { after: [days("stayLengthPeriod")] };
    case "lastStayDays":
      return { after: [days("lastStayPeriod")] };
    case "nationalId":
      return {
        after: [
          { id: "usSsn", label: "U.S. Social Security Number", value: digits("usSsn") },
          { id: "usTaxId", label: "U.S. Taxpayer ID Number", value: digits("usTaxId") },
        ],
      };
    case "primaryPhone":
      return {
        after: [
          { id: "secondaryPhone", label: "Secondary Phone Number", value: DOES_NOT_APPLY_EN },
          {
            id: "workPhone",
            label: "Work Phone Number",
            value: (isWorking(answers) && formatCeacPhone(String(answers.employerPhone ?? ""))) || DOES_NOT_APPLY_EN,
          },
        ],
      };
    case "formerSpouseSurnames": {
      const count = 1 + readEntries(repeatGroup("otherFormerSpouses")!, answers.otherFormerSpouses).length;
      return {
        before: [
          {
            id: "formerSpouseCount",
            label: "Number of Former Spouses",
            value: String(count),
          },
        ],
      };
    }
    case "previousEmployerPhone": {
      if (!hadNoBoss(answers)) return {};
      const helperEs = "El trabajo era tuyo, entonces no tenías jefe. Marca esta casilla.";
      return {
        after: [
          ...(answers.previousJobKind === "business" ? [{ id: "previousJobTitle", label: "Job Title", value: "OWNER" }] : []),
          { id: "previousSupervisorSurnames", label: "Supervisor: Surnames", value: "DO NOT KNOW", helperEs },
          { id: "previousSupervisor", label: "Supervisor: Given Names", value: "DO NOT KNOW", helperEs },
        ],
      };
    }
    case "passportNumber":
      return {
        before: [{ id: "passportType", label: "Passport/Travel Document Type", value: "REGULAR" }],
        after: [{ id: "passportBookNumber", label: "Passport Book Number", value: DOES_NOT_APPLY_EN }],
      };
    default:
      return {};
  }
}

/** Rows CEAC does not show for these answers. */
function isUnusedRow(field: Ds160Field, answers: Ds160Answers): boolean {
  if (field.id === "workStatus") return isWorking(answers);
  if (field.id === "payerSameAddress") return answers.payer === "company";
  if (field.id === "jobTitle") return answers.occupationArea !== "other";
  // With tickets CEAC asks for both dates; without them, for the arrival and the length of stay.
  if (field.id === "tripEndDate") return answers.specificPlans === "no";
  if (field.id === "stayLengthDays") return answers.specificPlans === "yes";
  if (OPTIONAL_FIELD_IDS.has(field.id)) return !String(answers[field.id] ?? "").trim();
  // One row per network, so only the ones in use are worth copying.
  if (field.id === "usesSocialMedia") return answers.usesSocialMedia === "yes";
  return SOCIAL_FIELD_IDS.includes(field.id) && !String(answers[field.id] ?? "").trim();
}

function extraFieldRows(pageId: CeacPageId, rows: ExtraRow[] = []): CeacFieldRow[] {
  return rows.map((item) => ({
    id: item.id,
    ceacPageId: pageId,
    ceacLabelEn: item.label,
    helperEs: item.helperEs ?? "",
    valueEn: item.value,
    copiedHintEs: COPIED_HINT_ES,
  }));
}

/** The same boxes again for the second job, trip, or person on. */
function repeatedRows(list: Ds160Field, pageId: CeacPageId, answers: Ds160Answers, schema: Ds160Schema): CeacFieldRow[] {
  const group = repeatGroup(list.id);
  if (!group) return [];
  const fields = schema.fields.filter((field) => group.fields.includes(field.id) && field.mapsTo.ceacPage !== "none");
  return readEntries(group, answers[list.id]).flatMap((entry, index) => {
    const own = entryAnswers(group, answers, entry);
    const rows = fields.filter((field) => appliesToEntry(group, field, own)).flatMap((field) => [
      rowForField(field, pageId, own, entryFieldId(field.id, index)),
      ...extraFieldRows(pageId, extraRows(field.id, own).after),
    ]);
    return rows.map((row, position) => ({
      ...row,
      id: entryFieldId(row.id, index),
      ceacLabelEn: `${row.ceacLabelEn} (${index + 2})`,
      helperEs: position === 0 ? "Oprime “Add Another” para abrir estas casillas." : row.helperEs,
    }));
  });
}

export function buildCeacPages(
  answers: Ds160Answers,
  schema: Ds160Schema = US_B1B2_DS160_SCHEMA,
): CeacPagePayload[] {
  const buckets = new Map<CeacPageId, CeacFieldRow[]>();
  for (const page of CEAC_PAGES) buckets.set(page.id, []);

  for (const field of schema.fields) {
    if (!isFieldVisible(field, answers) || isUnusedRow(field, answers)) continue;
    const pageId = resolveCeacPageId(field);
    if (!pageId) continue;
    if (field.type === "repeat") {
      buckets.get(pageId)?.push(...repeatedRows(field, pageId, answers, schema));
      continue;
    }
    const row = rowForField(field, pageId, answers);
    const extra = (rows?: ExtraRow[]) => extraFieldRows(pageId, rows);
    const { before, after } = extraRows(field.id, answers);
    if (field.id === (answers.usContactRelationship === "hotel" ? "usContactName" : "usContactSurnames") && (row.valueEn || answers.usContactName)) {
      // CEAC separates people from organizations: a hotel goes in the organization box.
      const hotel = answers.usContactRelationship === "hotel";
      buckets.get(pageId)?.push(hotel ? { ...row, valueEn: "DO NOT KNOW" } : row, {
        ...row,
        id: "usContactOrganization",
        ceacLabelEn: "Organization Name in the U.S.",
        valueEn: hotel ? row.valueEn : "DO NOT KNOW",
      });
      continue;
    }
    buckets.get(pageId)?.push(...extra(before), row, ...extra(after));
  }

  buckets.set("sign-submit", preparerFieldRows());

  return CEAC_PAGES.map((page) => ({
    id: page.id,
    titleEn: page.titleEn,
    titleEs: page.titleEs,
    fields: buckets.get(page.id) ?? [],
  }));
}

export function flattenCeacFields(pages: CeacPagePayload[]): CeacFieldRow[] {
  return pages.flatMap((page) => page.fields);
}
