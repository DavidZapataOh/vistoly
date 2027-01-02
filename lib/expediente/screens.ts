import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import { visaWithoutPrints } from "@/lib/expediente/trip";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";

/** A yes/no answer shown as one checkbox. Unchecked is stored too, once the traveler continues. */
export type ScreenToggle = {
  labelEs: string;
  checked: string;
  /** Unchecked means unanswered instead of the opposite answer. */
  explicit?: boolean;
};

export function toggleValue(toggle: ScreenToggle, isChecked: boolean): string {
  if (isChecked) return toggle.checked;
  if (toggle.explicit) return "";
  return toggle.checked === "yes" ? "no" : "yes";
}

/** Questions the traveler answers together. Fields stay in the DS-160 schema; only the presentation changes. */
export type DossierScreen = {
  id: string;
  chapter: string;
  titleEs: string;
  noteEs?: string;
  fields: string[];
  labels?: Record<string, string>;
  hints?: Record<string, string>;
  /** Said right above a question that asks for one of several, so nobody thinks that only one fits. */
  leads?: Record<string, string>;
  toggles?: Record<string, ScreenToggle>;
  /** Show the yes/no questions as a list to mark. This is the button that answers no to all of them. */
  checklistNone?: string;
  /** The usual answer, shown until the traveler gives another one and saved when they continue. */
  defaults?: Record<string, string>;
  /** The title already asks this question, so it is not repeated above the options. */
  titleAsks?: string;
  /** Title while the answers of a confirm screen are being written. */
  formTitleEs?: string;
  /** Show the answers as a list to confirm once they are all there. */
  confirm?: boolean;
};

export const SOCIAL_FIELD_IDS = ["socialInstagram", "socialFacebook", "socialTikTok", "socialX", "socialOther"];

export const DOSSIER_SCREENS: DossierScreen[] = [
  {
    id: "passport",
    chapter: "pasaporte-personal",
    titleEs: "Revisa los datos de tu pasaporte",
    formTitleEs: "Datos de tu pasaporte",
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
    labels: { sex: "Sexo al nacer" },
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
    fields: ["nationalId", "hasOtherNationality", "otherNationality", "otherPassport", "otherPassportNumber"],
    hints: { nationalId: "Sin puntos" },
    toggles: {
      hasOtherNationality: { labelEs: "Tengo o tuve otra nacionalidad", checked: "yes" },
      otherPassport: { labelEs: "También tengo el pasaporte de ese país", checked: "yes" },
    },
    labels: { otherNationality: "¿Cuál?", otherPassportNumber: "Número de ese pasaporte" },
  },
  {
    id: "nationality-list",
    chapter: "pasaporte-personal",
    titleEs: "Tus otras nacionalidades",
    noteEs: "Si tienes o tuviste alguna más, agrégala.",
    fields: ["otherNationalities"],
  },
  {
    id: "marital",
    chapter: "pasaporte-personal",
    titleEs: "¿Cuál es tu estado civil?",
    noteEs: "Si te casaste y se separaron sin hacer papeles, elige casado o casada.",
    fields: ["maritalStatus"],
  },
  {
    id: "home",
    chapter: "direccion-contacto",
    titleEs: "¿Dónde vives?",
    noteEs: "Si vives en el campo, pon la vereda y el nombre de la finca.",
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
    fields: ["primaryPhone", "secondaryPhone", "usedOtherPhone", "otherPhones", "email", "usedOtherEmail", "otherEmails"],
    labels: { primaryPhone: "Celular", email: "Correo", secondaryPhone: "Otro teléfono, si tienes", otherPhones: "¿Cuál número?", otherEmails: "¿Cuál correo?" },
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
    hints: Object.fromEntries(SOCIAL_FIELD_IDS.map((id) => [id, id === "socialOther" ? "LinkedIn anaperez" : "Tu usuario"])),
    toggles: { usesSocialMedia: { labelEs: "No uso redes sociales", checked: "no", explicit: true } },
  },
  {
    id: "trip-basics",
    chapter: "plan-viaje",
    titleEs: "Esto nos contaste de tu viaje",
    formTitleEs: "Cuéntanos de tu viaje",
    confirm: true,
    fields: ["tripPurpose", "payer"],
    labels: { tripPurpose: "¿A qué vas?", payer: "¿Quién paga?" },
  },
  {
    id: "payer",
    chapter: "plan-viaje",
    titleEs: "¿Quién paga tu viaje?",
    fields: [
      "payerName",
      "payerSurnames",
      "payerRelationship",
      "payerCompanyRelationship",
      "payerPhone",
      "payerEmail",
      "payerSameAddress",
    ],
    labels: {
      payerName: "Nombres",
      payerSurnames: "Apellidos",
      payerCompanyRelationship: "¿Qué relación tienes con esa empresa?",
      payerPhone: "Teléfono",
      payerEmail: "Correo",
    },
    hints: { payerCompanyRelationship: "Es cliente de mi empresa" },
  },
  {
    id: "payer-home",
    chapter: "plan-viaje",
    titleEs: "¿Dónde vive quien paga?",
    fields: ["payerCountry", "payerAddress", "payerCity", "payerState"],
    labels: { payerCountry: "País", payerAddress: "Dirección", payerCity: "Ciudad" },
  },
  {
    id: "trip-dates",
    chapter: "plan-viaje",
    titleEs: "¿Cuándo quieres viajar?",
    fields: [
      "arrivalDate",
      "stayLengthDays",
      "tripEndDate",
      "specificPlans",
      "arrivalCity",
      "arrivalFlight",
      "departureCity",
      "departureFlight",
      "visitPlaces",
    ],
    labels: { arrivalDate: "Fecha de ida, aunque sea aproximada", stayLengthDays: "¿Cuántos días?", tripEndDate: "Fecha de regreso" },
    hints: { visitPlaces: "Miami, Orlando" },
    toggles: { specificPlans: { labelEs: "Ya compré los tiquetes", checked: "yes" } },
  },
  {
    id: "stay",
    chapter: "plan-viaje",
    titleEs: "¿Dónde te vas a quedar?",
    noteEs: "Si vas a varias ciudades, pon donde llegas primero.",
    titleAsks: "stayType",
    fields: ["stayType", "stayName", "staySurnames", "usStreet", "usCity", "usState"],
    labels: { staySurnames: "Apellidos", usStreet: "Dirección", usCity: "Ciudad", usState: "Estado" },
  },
  {
    id: "companions",
    chapter: "acompanantes",
    titleEs: "¿Viajas con alguien?",
    titleAsks: "travelingWithOthers",
    fields: [
      "travelingWithOthers",
      "groupTravel",
      "groupName",
      "companionName",
      "companionSurnames",
      "companionRelationship",
    ],
    labels: {
      companionName: "Nombres",
      companionSurnames: "Apellidos",
      companionRelationship: "¿Qué es tuyo?",
    },
    leads: { companionName: "Empieza con una persona. Si van más, las agregas en la siguiente pantalla." },
    toggles: { groupTravel: { labelEs: "Voy en una excursión o grupo organizado", checked: "yes" } },
  },
  {
    id: "companion-list",
    chapter: "acompanantes",
    titleEs: "Las personas que van contigo",
    noteEs: "Si va alguien más, agrega a esa persona.",
    fields: ["otherCompanions"],
  },
  {
    id: "us-history",
    chapter: "viajes-anteriores",
    titleEs: "¿Ya has ido a Estados Unidos?",
    fields: [
      "beenToUs",
      "hadUsVisa",
      "lastArrivalDate",
      "lastStayPeriod",
      "lastStayDays",
      "usDriverLicense",
      "usDriverLicenseNumber",
      "usDriverLicenseState",
      "visaRefused",
      "visaRefusedExplain",
    ],
    labels: {
      lastArrivalDate: "¿Cuándo llegaste la última vez?",
      lastStayPeriod: "¿Cuánto te quedaste?",
      lastStayDays: "¿Cuántos?",
      usDriverLicenseNumber: "Número de la licencia",
      visaRefused: "¿Alguna vez te han negado la visa o la entrada a Estados Unidos? Cuenta aunque después te la hayan dado.",
      visaRefusedExplain: "¿Cuándo fue y qué te dijeron? Si fueron varias veces, cuéntalas todas.",
    },
    defaults: { lastStayPeriod: "days" },
    toggles: {
      usDriverLicense: { labelEs: "Tengo o tuve licencia de conducir de allá", checked: "yes" },
    },
  },
  {
    id: "license-list",
    chapter: "viajes-anteriores",
    titleEs: "Tus licencias de Estados Unidos",
    noteEs: "Si tuviste otra en otro estado, agrégala.",
    fields: ["otherUsLicenses"],
  },
  {
    id: "visit-list",
    chapter: "viajes-anteriores",
    titleEs: "Tus viajes a Estados Unidos",
    noteEs: "Agrega los otros viajes que hayas hecho. Con los últimos 5 basta.",
    fields: ["otherUsVisits"],
  },
  {
    id: "past-visa",
    chapter: "viajes-anteriores",
    titleEs: "Tu última visa americana",
    noteEs: "Si has tenido varias, habla de la más reciente. Marca solo lo que sea tu caso.",
    fields: [
      "visaIssueDate",
      "visaNumber",
      "visaSameType",
      "visaSameCountry",
      "visaTenPrinted",
      "visaLost",
      "visaLostYear",
      "visaLostExplain",
      "visaCancelled",
      "visaCancelledExplain",
    ],
    labels: { visaIssueDate: "Fecha en que te la dieron", visaNumber: "Número en rojo de la visa", visaLostExplain: "¿Qué pasó?", visaCancelledExplain: "¿Cuándo fue y por qué?" },
    toggles: {
      visaSameType: { labelEs: "No era de turismo ni negocios", checked: "no" },
      visaSameCountry: { labelEs: "No la saqué en Colombia", checked: "no" },
      visaTenPrinted: { labelEs: "No me tomaron las huellas de los 10 dedos", checked: "no" },
      visaLost: { labelEs: "Alguna vez se me perdió o me robaron la visa", checked: "yes" },
      visaCancelled: { labelEs: "Alguna vez me cancelaron una visa", checked: "yes" },
    },
  },
  {
    id: "us-contact",
    chapter: "contacto-eeuu",
    titleEs: "¿Conoces a alguien en Estados Unidos?",
    titleAsks: "contactSource",
    fields: [
      "contactSource",
      "usContactName",
      "usContactSurnames",
      "usContactRelationship",
      "usContactStreet",
      "usContactCity",
      "usContactState",
      "usContactPhone",
      "usContactEmail",
    ],
    labels: {
      usContactName: "Nombres",
      usContactSurnames: "Apellidos",
      usContactRelationship: "¿Qué es tuyo?",
      usContactStreet: "Dirección",
      usContactCity: "Ciudad",
      usContactState: "Estado",
      usContactPhone: "Teléfono",
      usContactEmail: "Correo",
    },
  },
  {
    id: "father",
    chapter: "familia",
    titleEs: "Tu papá",
    noteEs: "El formulario lo pide aunque ya haya fallecido.",
    fields: ["fatherGivenNames", "fatherSurnames", "fatherBirthDate", "fatherInUs", "fatherStatus"],
    labels: {
      fatherSurnames: "Apellidos",
      fatherGivenNames: "Nombres",
      fatherBirthDate: "Fecha de nacimiento",
      fatherStatus: "¿Qué papeles tiene allá?",
    },
    toggles: { fatherInUs: { labelEs: "Está en Estados Unidos", checked: "yes" } },
  },
  {
    id: "mother",
    chapter: "familia",
    titleEs: "Tu mamá",
    noteEs: "El formulario la pide aunque ya haya fallecido.",
    fields: ["motherGivenNames", "motherSurnames", "motherBirthDate", "motherInUs", "motherStatus"],
    labels: {
      motherSurnames: "Apellidos",
      motherGivenNames: "Nombres",
      motherBirthDate: "Fecha de nacimiento",
      motherStatus: "¿Qué papeles tiene allá?",
    },
    toggles: { motherInUs: { labelEs: "Está en Estados Unidos", checked: "yes" } },
  },
  {
    id: "partner",
    chapter: "familia",
    titleEs: "Tu pareja",
    fields: [
      "spouseGivenNames",
      "spouseSurnames",
      "spouseBirthDate",
      "spouseNationality",
      "spouseBirthCountry",
      "spouseBirthCity",
      "spouseSameAddress",
    ],
    labels: {
      spouseGivenNames: "Nombres",
      spouseSurnames: "Apellidos",
      spouseBirthDate: "Fecha de nacimiento",
      spouseNationality: "Nacionalidad",
      spouseBirthCountry: "País donde nació",
      spouseBirthCity: "Ciudad donde nació",
    },
    defaults: { spouseNationality: "COL" },
    toggles: {
      spouseSameAddress: { labelEs: "No vivimos juntos", checked: "no" },
    },
  },
  {
    id: "partner-home",
    chapter: "familia",
    titleEs: "¿Dónde vive tu pareja?",
    fields: ["spouseAddressCountry", "spouseAddress", "spouseAddressCity", "spouseAddressState", "spouseAddressUnknown"],
    labels: { spouseAddressCountry: "País", spouseAddress: "Dirección", spouseAddressCity: "Ciudad" },
    toggles: { spouseAddressUnknown: { labelEs: "No sé dónde vive", checked: "yes" } },
  },
  {
    id: "former-partner",
    chapter: "familia",
    titleEs: "Tu exesposo o exesposa",
    leads: { formerSpouseGivenNames: "Empieza con tu último matrimonio que terminó. Si tuviste otros, los agregas después." },
    fields: [
      "formerSpouseGivenNames",
      "formerSpouseSurnames",
      "formerSpouseBirthDate",
      "formerSpouseNationality",
      "formerSpouseBirthCountry",
      "formerSpouseBirthCity",
    ],
    labels: {
      formerSpouseGivenNames: "Nombres",
      formerSpouseSurnames: "Apellidos",
      formerSpouseBirthDate: "Fecha de nacimiento",
      formerSpouseNationality: "Nacionalidad",
      formerSpouseBirthCountry: "País donde nació",
      formerSpouseBirthCity: "Ciudad donde nació",
    },
    defaults: { formerSpouseNationality: "COL" },
  },
  {
    id: "former-marriage",
    chapter: "familia",
    titleEs: "Tu matrimonio anterior",
    fields: ["marriageDate", "marriageEndDate", "marriageEndCountry"],
    labels: {
      marriageDate: "¿Cuándo se casaron?",
      marriageEndDate: "¿Cuándo se divorciaron?",
      marriageEndCountry: "¿En qué país se divorciaron?",
    },
    defaults: { marriageEndCountry: "COL" },
  },
  {
    id: "marriage-list",
    chapter: "familia",
    titleEs: "Tus matrimonios",
    noteEs: "Si tuviste otro matrimonio que ya terminó, agrégalo.",
    fields: ["otherFormerSpouses"],
  },
  {
    id: "relatives",
    chapter: "familia",
    titleEs: "¿Tienes familia en Estados Unidos, aparte de tus papás?",
    noteEs: "Un novio o una novia no cuenta como familia.",
    leads: { relativeName: "Empieza con un familiar. Si tienes más, los agregas en la siguiente pantalla." },
    fields: [
      "immediateRelativesInUs",
      "otherRelativesInUs",
      "relativeName",
      "relativeSurnames",
      "relativeRelationship",
      "relativeStatus",
    ],
    labels: {
      relativeName: "Nombres",
      relativeSurnames: "Apellidos",
      relativeRelationship: "¿Qué es tuyo?",
      relativeStatus: "¿Qué papeles tiene allá?",
    },
  },
  {
    id: "relative-list",
    chapter: "familia",
    titleEs: "Tu familia en Estados Unidos",
    noteEs: "Si tienes esposo, esposa, otro hijo o hermano allá, agrégalo.",
    fields: ["otherImmediateRelatives"],
  },
  {
    id: "work-status",
    chapter: "trabajo-estudios",
    titleEs: "¿A qué te dedicas?",
    noteEs: "Si haces varias cosas, elige la principal. Si trabajas y estudias, elige el trabajo.",
    titleAsks: "workStatus",
    fields: [
      "workStatus",
      "unemployedReason",
    ],
  },
  {
    id: "job",
    chapter: "trabajo-estudios",
    titleEs: "¿En qué trabajas?",
    noteEs: "Si no recuerdas el día exacto, pon el 1 de ese mes.",
    fields: [
      "occupationArea",
      "jobTitle",
      "jobDuties",
      "jobStartDate",
      "monthlyIncome",
    ],
    labels: {
      occupationArea: "Área",
      jobTitle: "Tu cargo",
      jobDuties: "¿Qué haces en tu trabajo?",
      jobStartDate: "¿Desde cuándo?",
      monthlyIncome: "¿Cuánto ganas al mes, en pesos?",
    },
    hints: {
      jobTitle: "Auxiliar contable",
      jobDuties: "Cuéntalo en una frase",
    },
  },
  {
    id: "workplace",
    chapter: "trabajo-estudios",
    titleEs: "¿Dónde trabajas?",
    fields: [
      "employerName",
      "workFromHome",
      "employerCountry",
      "employerStreet",
      "employerCity",
      "employerState",
      "employerPhone",
    ],
    labels: {
      employerName: "Nombre de la empresa",
      employerCountry: "País",
      employerStreet: "Dirección",
      employerCity: "Ciudad",
      employerPhone: "Teléfono",
    },
    toggles: {
      workFromHome: { labelEs: "Trabajo desde mi casa", checked: "yes" },
    },
  },
  {
    id: "previous-job-question",
    chapter: "trabajo-estudios",
    titleEs: "¿Qué hacías antes, en los últimos 5 años?",
    titleAsks: "previousJobKind",
    noteEs: "Si trabajaste en algo, elige lo más reciente. Después agregas lo demás.",
    fields: ["previousJobKind", "previouslyEmployed"],
  },
  {
    id: "previous-job",
    chapter: "trabajo-estudios",
    titleEs: "Tu empleo anterior",
    noteEs: "Si no recuerdas el día exacto, pon el 1 de ese mes.",
    fields: [
      "previousEmployer",
      "previousJobTitle",
      "previousJobDuties",
      "previousJobStart",
      "previousJobEnd",
    ],
    labels: {
      previousEmployer: "Empresa",
      previousJobTitle: "Tu cargo",
      previousJobDuties: "¿Qué hacías?",
      previousJobStart: "¿Cuándo empezaste?",
      previousJobEnd: "¿Cuándo terminaste?",
    },
    hints: {
      previousJobDuties: "Cuéntalo en una frase",
    },
  },
  {
    id: "previous-workplace",
    chapter: "trabajo-estudios",
    titleEs: "¿Dónde quedaba ese trabajo?",
    noteEs: "Si no sabes la dirección o el teléfono, búscalos en Google Maps.",
    fields: [
      "previousWorkFromHome",
      "previousEmployerCountry",
      "previousEmployerStreet",
      "previousEmployerCity",
      "previousEmployerState",
      "previousEmployerPhone",
      "previousSupervisor",
      "previousSupervisorSurnames",
    ],
    labels: {
      previousEmployerCountry: "País",
      previousEmployerStreet: "Dirección",
      previousEmployerCity: "Ciudad",
      previousEmployerPhone: "Teléfono",
      previousSupervisor: "Nombres de tu jefe",
      previousSupervisorSurnames: "Apellidos de tu jefe",
    },
    toggles: {
      previousWorkFromHome: { labelEs: "Trabajaba desde la casa donde vivo hoy", checked: "yes" },
    },
  },
  {
    id: "job-list",
    chapter: "trabajo-estudios",
    titleEs: "A lo que te dedicaste antes",
    noteEs: "El formulario tiene espacio para los 2 más recientes. Lo de ahora no va aquí, y tus estudios van después.",
    fields: ["otherPreviousJobs"],
  },
  {
    id: "school",
    chapter: "trabajo-estudios",
    titleEs: "¿Qué fue lo último que estudiaste?",
    noteEs: "Si no recuerdas el día exacto, pon el 1 de ese mes. Si todavía estudias ahí, pon la de ayer como final.",
    fields: [
      "schoolName",
      "schoolCourse",
      "schoolStart",
      "schoolEnd",
      "attendedSchool",
    ],
    labels: {
      schoolName: "Colegio, universidad o instituto",
      schoolCourse: "¿Qué estudiaste?",
      schoolStart: "¿Cuándo empezaste?",
      schoolEnd: "¿Cuándo terminaste?",
    },
    hints: {
      schoolCourse: "Bachillerato, Contaduría...",
    },
    toggles: {
      attendedSchool: { labelEs: "No estudié bachillerato, ni carrera, ni curso técnico", checked: "no" },
    },
  },
  {
    id: "school-place",
    chapter: "trabajo-estudios",
    titleEs: "¿Dónde queda?",
    noteEs: "Si no sabes la dirección, búscala en Google Maps.",
    fields: [
      "schoolCountry",
      "schoolStreet",
      "schoolCity",
      "schoolState",
    ],
    labels: {
      schoolCountry: "País",
      schoolStreet: "Dirección",
      schoolCity: "Ciudad",
    },
  },
  {
    id: "school-list",
    chapter: "trabajo-estudios",
    titleEs: "Lo que has estudiado",
    noteEs: "Agrega los otros lugares donde estudiaste desde el bachillerato.",
    fields: ["otherSchools"],
  },
  {
    id: "travel-languages",
    chapter: "trabajo-estudios",
    titleEs: "Tus viajes y tus idiomas",
    fields: [
      "countriesVisited",
      "traveledAbroad",
      "languages",
    ],
    labels: {
      countriesVisited: "¿A qué países has viajado en los últimos 5 años?",
      languages: "¿Qué idiomas hablas?",
    },
    defaults: {
      languages: "Español",
    },
    toggles: {
      traveledAbroad: { labelEs: "No he salido de Colombia", checked: "no" },
    },
  },
  {
    id: "cases",
    chapter: "antecedentes",
    titleEs: "¿Algo de esto es tu caso?",
    checklistNone: "Nada de esto",
    fields: [
      "usedOtherName",
      "otherNames",
      "otherGivenNames",
      "permanentResidentElsewhere",
      "permanentResidenceCountry",
      "hasUsNumbers",
      "usSsn",
      "usTaxId",
      "lostPassport",
      "lostPassportCountry",
      "lostPassportNumber",
      "lostPassportExplain",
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
      "immigrantPetition",
      "immigrantPetitionExplain",
      "estaDenied",
      "estaDeniedExplain",
    ],
    hints: { militaryRank: "Soldado", militarySpecialty: "Infantería" },
    defaults: { lostPassportCountry: "COL", militaryCountry: "COL" },
  },
  {
    id: "name-list",
    chapter: "antecedentes",
    titleEs: "Los otros nombres que has usado",
    noteEs: "Si usaste otro más, agrégalo.",
    fields: ["moreOtherNames"],
  },
  {
    id: "lost-passport-list",
    chapter: "antecedentes",
    titleEs: "Los pasaportes que perdiste",
    noteEs: "Si perdiste otro o te lo robaron, agrégalo.",
    fields: ["otherLostPassports"],
  },
  {
    id: "military-list",
    chapter: "antecedentes",
    titleEs: "Tu servicio militar",
    noteEs: "Si prestaste servicio en otra fuerza o en otro país, agrégalo.",
    fields: ["otherMilitary"],
  },
  {
    id: "health",
    chapter: "antecedentes",
    titleEs: "Tu salud",
    checklistNone: "Ninguna me aplica",
    fields: [
      "communicableDisease",
      "communicableDiseaseExplain",
      "mentalDisorder",
      "mentalDisorderExplain",
      "drugAbuse",
      "drugAbuseExplain",
    ],
  },
  {
    id: "justice",
    chapter: "antecedentes",
    titleEs: "Problemas con la justicia",
    checklistNone: "Ninguna me aplica",
    fields: [
      "arrested",
      "arrestedExplain",
      "controlledSubstances",
      "controlledSubstancesExplain",
      "prostitution",
      "prostitutionExplain",
      "moneyLaundering",
      "moneyLaunderingExplain",
      "humanTrafficking",
      "humanTraffickingExplain",
      "aidedTrafficking",
      "aidedTraffickingExplain",
      "relativeTrafficking",
      "relativeTraffickingExplain",
    ],
  },
  {
    id: "armed-groups",
    chapter: "antecedentes",
    titleEs: "Grupos armados y terrorismo",
    noteEs: "Se las hacen a todo el mundo.",
    checklistNone: "Ninguna me aplica",
    fields: [
      "paramilitary",
      "paramilitaryExplain",
      "espionage",
      "espionageExplain",
      "terrorism",
      "terrorismExplain",
      "terrorismSupport",
      "terrorismSupportExplain",
      "terrorismMember",
      "terrorismMemberExplain",
      "relativeTerrorism",
      "relativeTerrorismExplain",
    ],
  },
  {
    id: "violence",
    chapter: "antecedentes",
    titleEs: "Violencia y abusos",
    noteEs: "Se las hacen a todo el mundo.",
    checklistNone: "Ninguna me aplica",
    fields: [
      "genocide",
      "genocideExplain",
      "torture",
      "tortureExplain",
      "politicalKillings",
      "politicalKillingsExplain",
      "childSoldiers",
      "childSoldiersExplain",
      "religiousFreedom",
      "religiousFreedomExplain",
      "populationControl",
      "populationControlExplain",
      "organTransplant",
      "organTransplantExplain",
    ],
  },
  {
    id: "immigration",
    chapter: "antecedentes",
    titleEs: "Problemas con migración",
    checklistNone: "Ninguna me aplica",
    fields: [
      "deportationHearing",
      "deportationHearingExplain",
      "visaFraud",
      "visaFraudExplain",
      "missedHearing",
      "missedHearingExplain",
      "overstayed",
      "overstayedExplain",
      "removedFromUs",
      "removedFromUsExplain",
    ],
  },
  {
    id: "us-rare",
    chapter: "antecedentes",
    titleEs: "Otros casos en Estados Unidos",
    checklistNone: "Ninguna me aplica",
    fields: [
      "childCustody",
      "childCustodyExplain",
      "illegalVoting",
      "illegalVotingExplain",
      "renouncedCitizenship",
      "renouncedCitizenshipExplain",
      "exchangeResidence",
      "exchangeResidenceExplain",
      "publicSchool",
      "publicSchoolExplain",
    ],
  },
  {
    id: "photo",
    chapter: "foto",
    titleEs: "Tu foto",
    noteEs: "Revisa que tu foto cumpla todo.",
    fields: ["photoRecent", "photoWhiteBackground", "photoFaceVisible", "photoNoGlasses", "photoLater"],
    toggles: { photoLater: { labelEs: "Todavía no la tengo. La hago después", checked: "yes" } },
  },
];

/** A yes/no box as it reads for this traveler. */
export function toggleFor(screen: DossierScreen, fieldId: string, answers: Ds160Answers): ScreenToggle | undefined {
  // The usual answer is the other one for those visas, and the usual answer is the box left blank.
  if (fieldId === "visaTenPrinted" && visaWithoutPrints(answers)) return { labelEs: "Me tomaron las huellas de los 10 dedos", checked: "yes" };
  return screen.toggles?.[fieldId];
}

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

export function checklistItems(fields: Ds160Field[]): Ds160Field[] {
  return fields.filter((field) => field.type === "yesno");
}

/** Marking a case. Without any case left the list is unanswered again, never a silent no. */
export function checklistPatch(items: Ds160Field[], answers: Ds160Answers, id: string, marked: boolean): Ds160Answers {
  if (marked) return { [id]: "yes" };
  const others = items.some((field) => field.id !== id && answers[field.id] === "yes");
  return others ? { [id]: "no" } : Object.fromEntries(items.map((field) => [field.id, ""]));
}

/** Usual answers and unchecked boxes on a screen, written down when the traveler continues. */
export function impliedAnswers(screen: DossierScreen, fields: Ds160Field[], answers: Ds160Answers): Ds160Answers {
  const patch: Ds160Answers = {};
  for (const field of fields) {
    const usual = screen.defaults?.[field.id];
    if (usual && !filled(answers[field.id])) patch[field.id] = usual;
    const toggle = toggleFor(screen, field.id, answers);
    if (toggle && !toggle.explicit && !filled(answers[field.id])) patch[field.id] = toggleValue(toggle, false);
  }
  // Someone who marked one case has read the list, so the rest are a no. Without any mark they still have to say it.
  const items = screen.checklistNone ? checklistItems(fields) : [];
  if (items.some((field) => answers[field.id] === "yes")) {
    for (const field of items) if (answers[field.id] !== "yes") patch[field.id] = "no";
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
  return proposed <= bogotaIsoDate() && proposed >= String(answers.birthDate ?? "") ? proposed : null;
}
