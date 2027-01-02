import { isMonthOnly, knownDate, MONTH_DATE_FIELDS } from "@/lib/expediente/month-date";
import { currentSchoolSource, formAnswers } from "@/lib/ds160/form-answers";
import { isListAnswer, splitAnswer } from "@/lib/ds160/lists";
import { readSocialAccounts } from "@/lib/ds160/social";
import { isParentUnknown } from "@/lib/expediente/family";
import { SOCIAL_FIELD_IDS } from "@/lib/expediente/screens";
import { hadNoBoss, isWorking } from "@/lib/expediente/work";
import { usStateName } from "@/lib/geo/us-states";
import { formatCeacPhone, formatCeacStreet, formatCeacText, formatCeacPlace, formatCeacValue, transliterateToAscii } from "@/lib/ds160/format";
import { boxFor, boxRule, boxText, withoutDots } from "@/lib/ds160/limits";
import { answerSpanish, countrySpanish, editHref, questionSpanish } from "@/lib/ds160/spanish";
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
  questionEs?: string;
  answerEs?: string;
  /** Only for what the traveler answered. The rest was filled in by Vistoly. */
  editHref?: string;
  /** How it goes in the form, when it is not a box to paste into. */
  entry?: "mark" | "list" | "date";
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
  "otherNationalities",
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
  "otherMilitary",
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
  lastStayPeriod: { days: "DAY(S)", weeks: "WEEK(S)", months: "MONTH(S)", years: "YEAR(S)", hours: "LESS THAN 24 HOURS" },
  payerRelationship: {
    partner: "OTHER",
    spouse: "SPOUSE",
    child: "CHILD",
    parent: "PARENT",
    relative: "OTHER RELATIVE",
    friend: "FRIEND",
    other: "OTHER",
  },
  companionRelationship: {
    partner: "OTHER",
    coworker: "BUSINESS ASSOCIATE",
    spouse: "SPOUSE",
    child: "CHILD",
    parent: "PARENT",
    relative: "OTHER RELATIVE",
    friend: "FRIEND",
    other: "OTHER",
  },
  usContactRelationship: {
    spouse: "SPOUSE",
    business: "BUSINESS ASSOCIATE",
    company: "BUSINESS ASSOCIATE",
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
/** The form refuses slashes here too. */
export const PREPARER_RELATIONSHIP = "TRAVEL AND VISA ASSISTANCE PLATFORM";
const PREPARER_PLACE = { city: "MEDELLIN", state: "ANTIOQUIA", country: "COLOMBIA" };
export const PREPARER_HONESTY_ES =
  "La respuesta honesta es sí, porque Vistoly preparó tus respuestas. Decir que no sería una declaración falsa.";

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
/** As it reads in the list of the form, with its commas and parentheses. */
const countryEnglish = (code: string) => transliterateToAscii(COUNTRY_NAMES_EN[code] ?? code).toUpperCase();
/** Places Colombians write in Spanish. */
const PLACE_VALUE_FIELD = /^(us|usContact|arrival|departure)(City|State)$|^visitPlaces$/;

/** Filadelfia is also a town in Caldas, so only the places that are in the United States change. */
function isUsPlace(fieldId: string, answers: Ds160Answers): boolean {
  return PLACE_VALUE_FIELD.test(fieldId) || (PLACE_FIELD.test(fieldId) && answers[fieldId.replace(PLACE_FIELD, "Country")] === "USA");
}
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
const PLAIN_NUMBER_FIELDS = new Set(["passportNumber", "nationalId", "otherPassportNumber", "lostPassportNumber", "visaNumber", "usDriverLicenseNumber", "usSsn", "usTaxId"]);
/** People write the kind of document before its number. */
const DOCUMENT_KIND = /^(C\.?\s?C|T\.?\s?I|C\.?\s?E|R\.?\s?C|NUIP)\b\.?\s*/i;
const US_STATE_VALUE_FIELDS = new Set(["usState", "usContactState", "usDriverLicenseState"]);

export function ceacValueForField(field: Ds160Field, answers: Ds160Answers): string {
  const saved = MONTH_DATE_FIELDS.has(field.id) ? knownDate(field.id, answers) : answers[field.id];
  const raw = field.assumed !== undefined && (saved === null || saved === undefined || saved === "") ? field.assumed : saved;
  if (field.blankDoesNotApply && (raw === null || raw === undefined || String(raw).trim() === "")) return "DOES NOT APPLY";
  if (raw === null || raw === undefined) return "";
  if (field.verbatim && !isDoesNotApplyValue(raw)) return String(raw).trim();
  if (typeof raw === "string" && COUNTRY_VALUE_FIELD.test(field.id)) {
    return raw.split(",").map((code) => countryEnglish(code.trim())).join(", ");
  }
  if (field.id === "languages" && typeof raw === "string") {
    const names = raw.split(",").map((name) => LANGUAGES.find(([es]) => es === name.trim())?.[1] ?? name.trim());
    return formatCeacText(names.join(", "));
  }
  if (US_STATE_VALUE_FIELDS.has(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw) && !isDoNotKnowValue(raw)) {
    return formatCeacText(usStateName(raw));
  }
  if (isUsPlace(field.id, answers) && !US_STATE_VALUE_FIELDS.has(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw) && !isDoNotKnowValue(raw)) {
    const text = PLACE_NAMES_EN.reduce((current, [spanish, english]) => current.replace(spanish, english), formatCeacText(raw));
    return field.id === "visitPlaces" ? text : formatCeacPlace(withoutDots(text)).text;
  }
  if (PLACE_FIELD.test(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw) && !isDoNotKnowValue(raw)) return formatCeacPlace(withoutDots(formatCeacText(raw))).text;
  if (STREET_FIELD.test(field.id) && typeof raw === "string") return formatCeacStreet(raw).lines[0] ?? "";
  if (field.id === "otherPhones" && typeof raw === "string") return raw.split(",").map(formatCeacPhone).filter(Boolean).join(", ");
  if (PLAIN_NUMBER_FIELDS.has(field.id) && typeof raw === "string" && !isDoesNotApplyValue(raw) && !isDoNotKnowValue(raw)) {
    return formatCeacText(field.id === "nationalId" ? raw.trim().replace(DOCUMENT_KIND, "") : raw).replace(/[^A-Z0-9]/g, "");
  }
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

/** The rest of the help is for answering, and here the answer is already given. */
const GUIDE_HELP = new Set(["surnames"]);

function rowForField(field: Ds160Field, pageId: CeacPageId, answers: Ds160Answers, key = field.id): CeacFieldRow {
  const sourceEs = spanishText(field, answers);
  return {
    id: field.id,
    ceacPageId: pageId,
    ceacLabelEn: field.mapsTo.ds160,
    helperEs: longNameHelp(field, answers) ?? socialLinkHelp(field.id, answers) ?? (isMonthOnly(answers[field.id]) ? "No recordabas el día, así que este es aproximado." : GUIDE_HELP.has(field.id) ? field.helpEs : ""),
    valueEn: sourceEs ? boxText(field.id, englishText(field, answers, key) ?? "") : ceacValueForField(field, answers),
    copiedHintEs: COPIED_HINT_ES,
    ...(sourceEs ? { sourceEs } : {}),
    questionEs: questionSpanish(field, answers),
    answerEs: answerSpanish(field, answers),
    editHref: editHref(field.id),
    entry: entryKind(field),
  };
}

function entryKind(field: Ds160Field): CeacFieldRow["entry"] {
  if (field.type === "yesno") return "mark";
  if (field.type === "date") return "date";
  return field.type === "select" || COUNTRY_VALUE_FIELD.test(field.id) || US_STATE_VALUE_FIELDS.has(field.id) ? "list" : undefined;
}

function isOrganizationContact(answers: Ds160Answers): boolean {
  return answers.usContactRelationship === "hotel" || answers.usContactRelationship === "company";
}

export function preparerFieldRows(): CeacFieldRow[] {
  return [
    {
      id: "preparerAssisted",
      questionEs: "¿Alguien te ayudó a llenar el formulario?",
      answerEs: "Sí",
      entry: "mark",
      ceacPageId: "sign-submit",
      ceacLabelEn: PREPARER_ASSISTED_QUESTION,
      helperEs: PREPARER_HONESTY_ES,
      valueEn: "YES",
      copiedHintEs: COPIED_HINT_ES,
    },
    {
      id: "preparerOrganization",
      questionEs: "Empresa que te ayudó",
      answerEs: "Vistoly",
      ceacPageId: "sign-submit",
      ceacLabelEn: "Organization Name",
      helperEs: "",
      valueEn: PREPARER_ORGANIZATION,
      copiedHintEs: COPIED_HINT_ES,
    },
    {
      id: "preparerRelationship",
      questionEs: "¿Qué es esa empresa para ti?",
      answerEs: "Plataforma de ayuda para viajes y visas",
      ceacPageId: "sign-submit",
      ceacLabelEn: "Relationship to You",
      helperEs: "",
      valueEn: PREPARER_RELATIONSHIP,
      copiedHintEs: COPIED_HINT_ES,
    },
    ...([
      ["preparerCity", "City", PREPARER_PLACE.city, "Ciudad de la empresa"],
      ["preparerState", "State/Province", PREPARER_PLACE.state, "Departamento de la empresa"],
      ["preparerCountry", "Country/Region", PREPARER_PLACE.country, "País de la empresa"],
    ] as const).map(([id, ceacLabelEn, valueEn, questionEs]) => ({
      id,
      ceacPageId: "sign-submit" as const,
      ceacLabelEn,
      helperEs: "",
      valueEn,
      copiedHintEs: COPIED_HINT_ES,
      questionEs,
      ...(id === "preparerCountry" ? { entry: "list" as const } : {}),
    })),
  ];
}

type ExtraRow = { id: string; label: string; value: string; helperEs?: string; question: string; answer?: string; from?: string; entry?: CeacFieldRow["entry"] };

const DOES_NOT_APPLY_EN = "DOES NOT APPLY";

/** Boxes CEAC shows that need no question, because the answer is fixed or already given elsewhere. */
function extraRows(fieldId: string, answers: Ds160Answers): { before?: ExtraRow[]; after?: ExtraRow[] } {
  const digits = (id: string) =>
    (answers.hasUsNumbers === "yes" && String(answers[id] ?? "").replace(/\D/g, "")) || DOES_NOT_APPLY_EN;
  const own = (id: string) => (digits(id) === DOES_NOT_APPLY_EN ? "No tienes" : digits(id));
  const days = (id: string): ExtraRow => ({ id, label: "Time period", value: "DAY(S)", helperEs: "Está en la lista de al lado.", question: "¿En días, semanas o meses?", answer: "Días", entry: "list" });
  if (STREET_FIELD.test(fieldId)) {
    const { lines, cut } = formatCeacStreet(String(answers[fieldId] ?? ""));
    if (!lines[1]) return {};
    const helperEs = cut ? "La dirección es muy larga y no cupo completa. Revísala." : "Tu dirección no cabe en una sola línea.";
    return { after: [{ id: `${fieldId}2`, label: "Street Address (Line 2)", value: lines[1], helperEs, question: "Segunda línea de la dirección", from: fieldId }] };
  }
  switch (fieldId) {
    case "tripPurpose":
      return { after: [{ id: "tripPurposeVisa", label: "Specify", value: VISITOR_VISA, helperEs: "Es la opción que termina en (B1/B2).", question: "Tipo de visa", answer: "Negocios o turismo (B1/B2)", entry: "list" }] };
    case "stayLengthDays":
      return { after: [days("stayLengthPeriod")] };
    case "nationalId":
      return {
        after: [
          { id: "usSsn", label: "U.S. Social Security Number", value: digits("usSsn"), question: "Número de Seguro Social de Estados Unidos", answer: own("usSsn"), from: "hasUsNumbers" },
          { id: "usTaxId", label: "U.S. Taxpayer ID Number", value: digits("usTaxId"), question: "Número de impuestos de Estados Unidos", answer: own("usTaxId"), from: "hasUsNumbers" },
        ],
      };
    case "secondaryPhone": {
      const workPhone = isWorking(answers) ? formatCeacPhone(String(answers.employerPhone ?? "")) : "";
      return {
        after: [
          {
            id: "workPhone",
            label: "Work Phone Number",
            value: workPhone || DOES_NOT_APPLY_EN,
            question: "Teléfono de tu trabajo",
            answer: workPhone ? String(answers.employerPhone) : "No aplica",
            from: workPhone ? "employerPhone" : undefined,
          },
        ],
      };
    }
    case "formerSpouseSurnames": {
      const count = 1 + readEntries(repeatGroup("otherFormerSpouses")!, answers.otherFormerSpouses).length;
      return {
        before: [
          {
            id: "formerSpouseCount",
            label: "Number of Former Spouses",
            value: String(count),
            question: "¿Con cuántas personas estuviste casado o casada antes?",
            answer: String(count),
          },
        ],
      };
    }
    case "previousEmployerPhone": {
      if (!hadNoBoss(answers)) return {};
      const helperEs = "El trabajo era tuyo, entonces no tenías jefe.";
      return {
        after: [
          ...(answers.previousJobKind === "business" ? [{ id: "previousJobTitle", label: "Job Title", value: "OWNER", question: "Tu cargo en ese negocio", answer: "Dueño o dueña" }] : []),
          { id: "previousSupervisorSurnames", label: "Supervisor: Surnames", value: "DO NOT KNOW", helperEs, question: "Apellidos de tu jefe en ese trabajo", answer: "No tenías jefe" },
          { id: "previousSupervisor", label: "Supervisor: Given Names", value: "DO NOT KNOW", helperEs, question: "Nombres de tu jefe en ese trabajo", answer: "No tenías jefe" },
        ],
      };
    }
    case "passportNumber":
      return {
        before: [{ id: "passportType", label: "Passport/Travel Document Type", value: "REGULAR", question: "Tipo de pasaporte", answer: "Normal", entry: "list" }],
        after: [
          { id: "passportBookNumber", label: "Passport Book Number", value: DOES_NOT_APPLY_EN, question: "Número de la libreta del pasaporte", answer: "No aplica" },
          {
            id: "passportAuthority",
            label: "Country/Authority that Issued Passport/Travel Document",
            value: countryEnglish(String(answers.nationality ?? "")),
            helperEs: "El país que da el pasaporte, aunque lo hayas sacado en otra parte.",
            question: "País que da el pasaporte",
            answer: countrySpanish(String(answers.nationality ?? "")),
            entry: "list",
          },
        ],
      };
    default:
      return {};
  }
}

/** Rows CEAC does not show for these answers. */
function isUnusedRow(field: Ds160Field, answers: Ds160Answers): boolean {
  const parent = /^(father|mother)(BirthDate|InUs|Status)$/.exec(field.id)?.[1] as "father" | "mother" | undefined;
  if (parent && isParentUnknown(parent, answers)) return true;
  if (field.id === "workStatus") return isWorking(answers);
  if (field.id === "payerSameAddress") return answers.payer === "company";
  if (field.id === "jobTitle") return answers.occupationArea !== "other";
  // With tickets CEAC asks for both dates; without them, for the arrival and the length of stay.
  if (field.id === "tripEndDate") return answers.specificPlans === "no";
  if (field.id === "stayLengthDays") return answers.specificPlans === "yes";
  if (OPTIONAL_FIELD_IDS.has(field.id)) return !String(answers[field.id] ?? "").trim();
  // The networks have rows of their own.
  return SOCIAL_FIELD_IDS.includes(field.id);
}

const MAIN_NETWORKS: Record<string, string> = { socialInstagram: "INSTAGRAM", socialFacebook: "FACEBOOK", socialX: "TWITTER" };

/** The form has a list of networks with a user for each, and then a question about any other website. */
function socialRows(pageId: CeacPageId, answers: Ds160Answers): CeacFieldRow[] {
  const row = (id: string, ceacLabelEn: string, valueEn: string, questionEs: string, helperEs = "", more: Partial<CeacFieldRow> = {}): CeacFieldRow => ({
    id,
    ceacPageId: pageId,
    ceacLabelEn,
    helperEs,
    valueEn,
    copiedHintEs: COPIED_HINT_ES,
    questionEs,
    answerEs: valueEn,
    editHref: editHref("usesSocialMedia"),
    ...more,
  });
  const inUse = answers.usesSocialMedia !== "no";
  const user = (id: string) => (inUse ? String(answers[id] ?? "").trim() : "");
  const more = (inUse ? readSocialAccounts(user("socialOther")) : []).filter((account) => account !== null);
  const listed = [
    ...Object.entries(MAIN_NETWORKS).filter(([id]) => user(id)).map(([id, network]) => ({ network, user: user(id), help: socialLinkHelp(id, answers) ?? "" })),
    ...more.filter((account) => account.listed).map((account) => ({ ...account, help: "" })),
  ];
  const others = [
    ...(user("socialTikTok") ? [{ network: "TIKTOK", user: user("socialTikTok"), help: socialLinkHelp("socialTikTok", answers) ?? "" }] : []),
    ...more.filter((account) => !account.listed).map((account) => ({ ...account, help: "" })),
  ];
  const place = (index: number) => (index === 0 ? "" : `~${index + 1}`);
  const again = (index: number) => (index === 0 ? "" : ` (${index + 1})`);
  const pairs = (rows: typeof listed, id: string, platform: string, handle: string) =>
    rows.flatMap((item, index) => [
      row(`${id}Platform${place(index)}`, platform + again(index), item.network, `Red social${again(index)}`, index === 0 ? "" : "Oprime “Add Another” para abrir estas casillas.", id === "social" ? { entry: "list" } : {}),
      row(`${id}User${place(index)}`, handle + again(index), item.user, `Tu usuario en esa red${again(index)}`, item.help),
    ]);
  return [
    ...(listed.length > 0 ? pairs(listed, "social", "Social Media Provider/Platform", "Social Media Identifier") : [row("socialPlatform", "Social Media Provider/Platform", "NONE", "¿Usas redes sociales de esta lista?", "", { answerEs: "No", entry: "list" })]),
    row("otherWebsites", "Do you wish to provide information about your presence on any other websites or applications you have used within the last five years?", others.length > 0 ? "YES" : "NO", "¿Usas otras redes o páginas?", "", { answerEs: others.length > 0 ? "Sí" : "No", entry: "mark" }),
    ...pairs(others, "otherWebsite", "Additional Social Media Platform", "Additional Social Media Handle"),
  ];
}

/** One box per phone, place or language, which the form opens with Add Another. */
function rowsForField(field: Ds160Field, pageId: CeacPageId, answers: Ds160Answers): CeacFieldRow[] {
  const raw = answers[field.id];
  const parts = isListAnswer(field.id) && typeof raw === "string" ? splitAnswer(field.id, raw) : [];
  if (parts.length < 2) return [rowForField(field, pageId, answers)];
  return parts.map((part, index) => {
    const row = rowForField(field, pageId, { ...answers, [field.id]: part });
    return index === 0 ? row : { ...row, id: entryFieldId(field.id, index - 1), ceacLabelEn: `${row.ceacLabelEn} (${index + 1})`, questionEs: `${row.questionEs} (${index + 1})`, helperEs: "Oprime “Add Another” para abrir esta casilla." };
  });
}

function extraFieldRows(pageId: CeacPageId, rows: ExtraRow[] = []): CeacFieldRow[] {
  return rows.map((item) => ({
    id: item.id,
    ceacPageId: pageId,
    ceacLabelEn: item.label,
    helperEs: item.helperEs ?? "",
    valueEn: item.value,
    copiedHintEs: COPIED_HINT_ES,
    questionEs: item.question,
    answerEs: item.answer,
    editHref: item.from ? editHref(item.from) : undefined,
    entry: item.entry,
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
      questionEs: `${row.questionEs} (${index + 2})`,
      editHref: row.editHref && editHref(list.id),
      helperEs: position === 0 ? "Oprime “Add Another” para abrir estas casillas." : row.helperEs,
    }));
  });
}

export function buildCeacPages(
  saved: Ds160Answers,
  schema: Ds160Schema = US_B1B2_DS160_SCHEMA,
): CeacPagePayload[] {
  const answers = formAnswers(saved);
  const currentSchool = currentSchoolSource(saved);
  const buckets = new Map<CeacPageId, CeacFieldRow[]>();
  for (const page of CEAC_PAGES) buckets.set(page.id, []);

  for (const field of schema.fields) {
    if (!isFieldVisible(field, answers) || isUnusedRow(field, answers)) continue;
    const pageId = resolveCeacPageId(field);
    if (!pageId) continue;
    if (field.id === "usesSocialMedia") {
      buckets.get(pageId)?.push(...socialRows(pageId, answers));
      continue;
    }
    if (field.type === "repeat") {
      buckets.get(pageId)?.push(...repeatedRows(field, pageId, answers, schema));
      continue;
    }
    const extra = (rows?: ExtraRow[]) => extraFieldRows(pageId, rows);
    if (currentSchool && /^(attendedSchool|school[A-Z])/.test(field.id)) {
      // These answers were given in the questions about what the person does today.
      const from = currentSchool[field.id];
      const here = <T extends CeacFieldRow>(item: T): T => ({ ...item, editHref: from && editHref(from) });
      const own = rowForField(field, pageId, answers);
      const note = "El formulario también cuenta el lugar donde estudias hoy.";
      const row = here(field.id === "attendedSchool" ? { ...own, helperEs: note } : own);
      buckets.get(pageId)?.push(row, ...extra(extraRows(field.id, answers).after).map(here));
      continue;
    }
    const rows = rowsForField(field, pageId, answers);
    const row = rows[0]!;
    const { before, after } = extraRows(field.id, answers);
    if (field.id === (isOrganizationContact(answers) ? "usContactName" : "usContactSurnames") && (row.valueEn || answers.usContactName)) {
      // CEAC separates people from organizations: a hotel goes in the organization box.
      const hotel = isOrganizationContact(answers);
      buckets.get(pageId)?.push(hotel ? { ...row, valueEn: "DO NOT KNOW", questionEs: "Persona de contacto en Estados Unidos", answerEs: "Ninguna, es un hotel o una empresa" } : row, {
        ...row,
        id: "usContactOrganization",
        ceacLabelEn: "Organization Name in the U.S.",
        valueEn: hotel ? row.valueEn : "DO NOT KNOW",
        ...(hotel ? {} : { questionEs: "Hotel o empresa de contacto en Estados Unidos", answerEs: "Ninguno, es una persona" }),
      });
      continue;
    }
    buckets.get(pageId)?.push(...extra(before), ...rows, ...extra(after));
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
