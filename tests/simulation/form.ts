import type { CeacPagePayload } from "@/lib/ds160/ceac-pages";
import countryNames from "@/lib/geo/country-names-en.json";
import { US_STATES } from "@/lib/geo/us-states";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

/**
 * A stand-in for the DS-160, written from the official copies of the form and the messages it shows,
 * and not from the dossier, so that both can disagree.
 */
export type FormProblem = { code: string; box: string; value: string };

type Kind =
  | "yesno" | "name" | "organization" | "street" | "city" | "state" | "usState" | "postal" | "country"
  | "phone" | "email" | "past" | "before today" | "future" | "text" | "explain" | "document" | "visa number" | "nine digits" | "number" | "year" | "any" | readonly string[];
type Box = { id: string; kind: Kind; notApply?: boolean; notKnow?: boolean; optional?: boolean; many?: boolean; source?: string; entry?: Ds160Answers };

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const COUNTRIES = new Set(Object.values(countryNames as Record<string, string>).map((name) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()));
const STATES = new Set(US_STATES.map((state) => state.name.toUpperCase()));
const PERSON_RELATION = ["SPOUSE", "CHILD", "PARENT", "OTHER RELATIVE", "FRIEND", "OTHER"] as const;
const COMPANION_RELATION = ["PARENT", "SPOUSE", "CHILD", "OTHER RELATIVE", "FRIEND", "BUSINESS ASSOCIATE", "OTHER"] as const;
const PERIOD = ["YEAR(S)", "MONTH(S)", "WEEK(S)", "DAY(S)", "LESS THAN 24 HOURS"] as const;
const NETWORKS = ["ASK.FM", "DOUBAN", "FACEBOOK", "FLICKR", "GOOGLE+", "INSTAGRAM", "LINKEDIN", "MYSPACE", "PINTEREST", "QZONE (QQ)", "REDDIT", "SINA WEIBO", "TENCENT WEIBO", "TUMBLR", "TWITTER", "TWOO", "VINE", "VKONTAKTE (VK)", "YOUKU", "YOUTUBE"] as const;
const STATUS = ["U.S. CITIZEN", "U.S. LEGAL PERMANENT RESIDENT", "NONIMMIGRANT", "OTHER/I DON'T KNOW"] as const;
const OCCUPATIONS = ["AGRICULTURE", "ARTIST/PERFORMER", "BUSINESS", "COMMUNICATIONS", "COMPUTER SCIENCE", "CULINARY/FOOD SERVICES", "EDUCATION", "ENGINEERING", "GOVERNMENT", "HOMEMAKER", "LEGAL PROFESSION", "MEDICAL/HEALTH", "MILITARY", "NATURAL SCIENCE", "NOT EMPLOYED", "PHYSICAL SCIENCES", "RELIGIOUS VOCATION", "RESEARCH", "RETIRED", "SOCIAL SCIENCE", "STUDENT", "OTHER"] as const;

function address(prefix: { street: string; city: string; state: string; postal: string; country: string }): Box[] {
  return [
    { id: prefix.street, kind: "street" },
    { id: prefix.city, kind: "city" },
    { id: prefix.state, kind: "state", notApply: true },
    { id: prefix.postal, kind: "postal", notApply: true },
    { id: prefix.country, kind: "country" },
  ];
}

/** The boxes the form shows to someone in this situation. */
function boxesFor(a: Ds160Answers): Box[] {
  const yes = (id: string) => a[id] === "yes";
  const boxes: Box[] = [];
  const add = (...items: Box[]) => boxes.push(...items);
  const when = (condition: boolean, ...items: Box[]) => condition && add(...items);

  // Personal 1 and 2
  add({ id: "surnames", kind: "name" }, { id: "givenNames", kind: "name" }, { id: "fullNameNative", kind: "any", notApply: true });
  add({ id: "usedOtherName", kind: "yesno" }, { id: "hasTelecode", kind: "yesno" });
  when(yes("usedOtherName"), { id: "otherNames", kind: "name" }, { id: "otherGivenNames", kind: "name" });
  add({ id: "sex", kind: ["MALE", "FEMALE"] }, { id: "maritalStatus", kind: ["MARRIED", "COMMON LAW MARRIAGE", "CIVIL UNION/DOMESTIC PARTNERSHIP", "SINGLE", "WIDOWED", "DIVORCED", "LEGALLY SEPARATED"] });
  add({ id: "birthDate", kind: "past" }, { id: "birthCity", kind: "city" }, { id: "birthState", kind: "state", notApply: true }, { id: "birthCountry", kind: "country" });
  add({ id: "nationality", kind: "country" }, { id: "hasOtherNationality", kind: "yesno" });
  when(yes("hasOtherNationality"), { id: "otherNationality", kind: "country" }, { id: "otherPassport", kind: "yesno" });
  when(yes("hasOtherNationality") && yes("otherPassport"), { id: "otherPassportNumber", kind: "document" });
  add({ id: "permanentResidentElsewhere", kind: "yesno" });
  when(yes("permanentResidentElsewhere"), { id: "permanentResidenceCountry", kind: "country", many: true });
  add({ id: "nationalId", kind: "document", notApply: true }, { id: "usSsn", kind: "nine digits", notApply: true }, { id: "usTaxId", kind: "nine digits", notApply: true });

  // Travel
  add({ id: "tripPurpose", kind: ["TEMP. BUSINESS OR PLEASURE VISITOR (B)"] }, { id: "tripPurposeVisa", kind: ["BUSINESS OR TOURISM (TEMPORARY VISITOR) (B1/B2)"] });
  add({ id: "specificPlans", kind: "yesno" }, { id: "arrivalDate", kind: "future" });
  if (yes("specificPlans")) {
    add({ id: "arrivalCity", kind: "city" }, { id: "arrivalFlight", kind: "text", optional: true }, { id: "tripEndDate", kind: "future" });
    add({ id: "departureCity", kind: "city" }, { id: "departureFlight", kind: "text", optional: true }, { id: "visitPlaces", kind: "text", many: true });
  } else {
    add({ id: "stayLengthDays", kind: "number" }, { id: "stayLengthPeriod", kind: ["DAY(S)"] });
  }
  add({ id: "usStreet", kind: "street" }, { id: "usCity", kind: "city" }, { id: "usState", kind: "usState" });
  add({ id: "payer", kind: ["SELF", "OTHER PERSON", "PRESENT EMPLOYER", "EMPLOYER IN THE U.S.", "OTHER COMPANY/ORGANIZATION"] });
  const person = ["family_co", "host_us", "other"].includes(String(a.payer));
  if (person) {
    add({ id: "payerSurnames", kind: "name" }, { id: "payerName", kind: "name" }, { id: "payerPhone", kind: "phone" }, { id: "payerEmail", kind: "email", notApply: true });
    add({ id: "payerRelationship", kind: PERSON_RELATION }, { id: "payerSameAddress", kind: "yesno" });
  }
  if (a.payer === "company") {
    add({ id: "payerName", kind: "organization" }, { id: "payerPhone", kind: "phone" }, { id: "payerCompanyRelationship", kind: "explain" });
  }
  when(a.payer === "company" || (person && a.payerSameAddress === "no"), ...address({ street: "payerAddress", city: "payerCity", state: "payerState", postal: "payerPostal", country: "payerCountry" }));

  // Companions
  add({ id: "travelingWithOthers", kind: "yesno" });
  if (yes("travelingWithOthers")) {
    add({ id: "groupTravel", kind: "yesno" });
    if (yes("groupTravel")) add({ id: "groupName", kind: "organization" });
    else add({ id: "companionSurnames", kind: "name" }, { id: "companionName", kind: "name" }, { id: "companionRelationship", kind: COMPANION_RELATION });
  }

  // Previous travel
  add({ id: "beenToUs", kind: "yesno" });
  if (yes("beenToUs")) {
    add({ id: "lastArrivalDate", kind: "past" }, { id: "lastStayPeriod", kind: PERIOD }, { id: "usDriverLicense", kind: "yesno" });
    when(a.lastStayPeriod !== "hours", { id: "lastStayDays", kind: "number" });
    when(yes("usDriverLicense"), { id: "usDriverLicenseNumber", kind: "document", notKnow: true }, { id: "usDriverLicenseState", kind: "usState" });
  }
  add({ id: "hadUsVisa", kind: "yesno" });
  if (yes("hadUsVisa")) {
    add({ id: "visaIssueDate", kind: "past" }, { id: "visaNumber", kind: "visa number", notKnow: true }, { id: "visaSameType", kind: "yesno" }, { id: "visaSameCountry", kind: "yesno" }, { id: "visaTenPrinted", kind: "yesno" }, { id: "visaLost", kind: "yesno" }, { id: "visaCancelled", kind: "yesno" });
    when(yes("visaLost"), { id: "visaLostYear", kind: "year" }, { id: "visaLostExplain", kind: "explain" });
    when(yes("visaCancelled"), { id: "visaCancelledExplain", kind: "explain" });
  }

  // Address and phone, passport
  add(...address({ street: "homeStreet", city: "homeCity", state: "homeState", postal: "homePostal", country: "homeCountry" }), { id: "mailingSame", kind: "yesno" });
  when(a.mailingSame === "no", ...address({ street: "mailingStreet", city: "mailingCity", state: "mailingState", postal: "mailingPostal", country: "mailingCountry" }));
  add({ id: "primaryPhone", kind: "phone" }, { id: "secondaryPhone", kind: "phone", notApply: true }, { id: "workPhone", kind: "phone", notApply: true }, { id: "usedOtherPhone", kind: "yesno" });
  when(yes("usedOtherPhone"), { id: "otherPhones", kind: "phone", many: true });
  add({ id: "email", kind: "email" }, { id: "usedOtherEmail", kind: "yesno" });
  when(yes("usedOtherEmail"), { id: "otherEmails", kind: "email", many: true });
  const text = (id: string) => (a.usesSocialMedia === "no" ? "" : String(a[id] ?? "").trim());
  const typed = text("socialOther").split(/[,;\n]/).map((part) => part.trim()).filter(Boolean);
  const isListed = (part: string) => NETWORKS.some((network) => part.toUpperCase().includes(network.split(" ")[0]!));
  const networks = ["socialInstagram", "socialFacebook", "socialX"].filter((id) => text(id)).length + typed.filter(isListed).length;
  const websites = (text("socialTikTok") ? 1 : 0) + typed.filter((part) => !isListed(part)).length;
  const times = (count: number, of: (suffix: string) => Box[]) => Array.from({ length: count }, (_, index) => of(index === 0 ? "" : `~${index + 1}`)).flat();
  if (networks === 0) add({ id: "socialPlatform", kind: ["NONE"] });
  add(...times(networks, (n) => [{ id: `socialPlatform${n}`, kind: NETWORKS }, { id: `socialUser${n}`, kind: "any" }]));
  add({ id: "otherWebsites", kind: [websites > 0 ? "YES" : "NO"] }, ...times(websites, (n): Box[] => [{ id: `otherWebsitePlatform${n}`, kind: "any" }, { id: `otherWebsiteUser${n}`, kind: "any" }]));
  add({ id: "passportType", kind: ["REGULAR"] }, { id: "passportNumber", kind: "document" }, { id: "passportBookNumber", kind: "text", notApply: true }, { id: "passportAuthority", kind: "country" }, { id: "passportIssueCountry", kind: "country" }, { id: "passportIssueCity", kind: "city" }, { id: "passportIssueDate", kind: "past" }, { id: "passportExpiryDate", kind: "future" }, { id: "lostPassport", kind: "yesno" });
  when(yes("lostPassport"), { id: "lostPassportNumber", kind: "document", notKnow: true }, { id: "lostPassportCountry", kind: "country" }, { id: "lostPassportExplain", kind: "explain" });

  // U.S. contact
  // One "Do Not Know" covers both names.
  when(!["hotel", "company"].includes(String(a.usContactRelationship)), { id: "usContactSurnames", kind: "name" });
  add({ id: "usContactName", kind: "name", notKnow: true }, { id: "usContactOrganization", kind: "organization", notKnow: true });
  add({ id: "usContactRelationship", kind: ["RELATIVE", "SPOUSE", "FRIEND", "BUSINESS ASSOCIATE", "EMPLOYER", "SCHOOL OFFICIAL", "OTHER"] }, { id: "usContactStreet", kind: "street" }, { id: "usContactCity", kind: "city" }, { id: "usContactState", kind: "usState" }, { id: "usContactPhone", kind: "phone" }, { id: "usContactEmail", kind: "email", notApply: true });

  // Family
  for (const parent of ["father", "mother"]) {
    add({ id: `${parent}Surnames`, kind: "name", notKnow: true }, { id: `${parent}GivenNames`, kind: "name", notKnow: true });
    // Without any name the form takes the rest of the boxes away.
    if (a[`${parent}Surnames`] === "DO_NOT_KNOW" && a[`${parent}GivenNames`] === "DO_NOT_KNOW") continue;
    add({ id: `${parent}BirthDate`, kind: "past", notKnow: true }, { id: `${parent}InUs`, kind: "yesno" });
    when(yes(`${parent}InUs`), { id: `${parent}Status`, kind: STATUS });
  }
  add({ id: "immediateRelativesInUs", kind: "yesno" });
  if (yes("immediateRelativesInUs")) add({ id: "relativeSurnames", kind: "name" }, { id: "relativeName", kind: "name" }, { id: "relativeRelationship", kind: ["SPOUSE", "FIANCÉ/FIANCÉE", "CHILD", "SIBLING"] }, { id: "relativeStatus", kind: STATUS });
  else add({ id: "otherRelativesInUs", kind: "yesno" });
  const status = String(a.maritalStatus);
  if (["married", "common_law", "separated", "widowed"].includes(status)) {
    add({ id: "spouseSurnames", kind: "name" }, { id: "spouseGivenNames", kind: "name" }, { id: "spouseBirthDate", kind: "past" }, { id: "spouseNationality", kind: "country" }, { id: "spouseBirthCity", kind: "city", notKnow: true }, { id: "spouseBirthCountry", kind: "country" });
  }
  if (["married", "common_law", "separated"].includes(status)) {
    add({ id: "spouseSameAddress", kind: ["SAME AS HOME ADDRESS", "DO NOT KNOW", "OTHER (SPECIFY ADDRESS)"] });
    when(a.spouseSameAddress === "no" && a.spouseAddressUnknown !== "yes", ...address({ street: "spouseAddress", city: "spouseAddressCity", state: "spouseAddressState", postal: "spouseAddressPostal", country: "spouseAddressCountry" }));
  }
  if (status === "divorced") {
    add({ id: "formerSpouseCount", kind: "number" }, { id: "formerSpouseSurnames", kind: "name" }, { id: "formerSpouseGivenNames", kind: "name" }, { id: "formerSpouseBirthDate", kind: "past" }, { id: "formerSpouseNationality", kind: "country" }, { id: "formerSpouseBirthCity", kind: "city", notKnow: true }, { id: "formerSpouseBirthCountry", kind: "country" });
    add({ id: "marriageDate", kind: "past" }, { id: "marriageEndDate", kind: "past" }, { id: "marriageEndHow", kind: "explain" }, { id: "marriageEndCountry", kind: "country" });
  }

  // Work and education
  const work = String(a.workStatus);
  const working = ["employed", "freelance", "business"].includes(work);
  add({ id: working ? "occupationArea" : "workStatus", kind: OCCUPATIONS });
  when(work === "unemployed", { id: "unemployedReason", kind: "explain" });
  when(working && a.occupationArea === "other", { id: "jobTitle", kind: "text" });
  if (working || work === "student") {
    add({ id: "employerName", kind: "organization" }, ...address({ street: "employerStreet", city: "employerCity", state: "employerState", postal: "employerPostal", country: "employerCountry" }));
    add({ id: "employerPhone", kind: "phone" }, { id: "jobStartDate", kind: "past" }, { id: "monthlyIncome", kind: "number", notApply: true }, { id: "jobDuties", kind: "explain" });
  }
  add({ id: "previouslyEmployed", kind: "yesno" });
  if (yes("previouslyEmployed")) {
    add({ id: "previousEmployer", kind: "organization" }, ...address({ street: "previousEmployerStreet", city: "previousEmployerCity", state: "previousEmployerState", postal: "previousEmployerPostal", country: "previousEmployerCountry" }));
    add({ id: "previousEmployerPhone", kind: "phone" }, { id: "previousJobTitle", kind: "text" }, { id: "previousSupervisorSurnames", kind: "name", notKnow: true }, { id: "previousSupervisor", kind: "name", notKnow: true }, { id: "previousJobStart", kind: "past" }, { id: "previousJobEnd", kind: "before today" }, { id: "previousJobDuties", kind: "explain" });
  }
  // "Have you attended any educational institutions at a level of secondary or above?" The one of today counts.
  const born = Date.parse(String(a.birthDate ?? ""));
  const birthday = new Date(born);
  birthday.setUTCFullYear(birthday.getUTCFullYear() + 12);
  const bogotaDay = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  const studiesNow = work === "student" && birthday.toISOString().slice(0, 10) <= bogotaDay && String(a.jobStartDate) < bogotaDay;
  const school = yes("attendedSchool") || studiesNow;
  add({ id: "attendedSchool", kind: [school ? "YES" : "NO"] });
  if (school) {
    const now: Ds160Answers = { schoolName: a.employerName!, schoolStreet: a.employerStreet!, schoolStart: a.jobStartDate!, schoolCourse: a.jobDuties! };
    const boxesOfSchool: Box[] = [{ id: "schoolName", kind: "organization" }, ...address({ street: "schoolStreet", city: "schoolCity", state: "schoolState", postal: "schoolPostal", country: "schoolCountry" }), { id: "schoolCourse", kind: "text" }, { id: "schoolStart", kind: "past" }, { id: "schoolEnd", kind: "before today" }];
    add(...(yes("attendedSchool") ? boxesOfSchool : boxesOfSchool.map((box) => ({ ...box, source: box.id, entry: now }))));
  }
  add({ id: "clanMember", kind: "yesno" }, { id: "languages", kind: "text", many: true }, { id: "traveledAbroad", kind: "yesno" }, { id: "organizationMember", kind: "yesno" }, { id: "specialSkills", kind: "yesno" }, { id: "militaryService", kind: "yesno" }, { id: "paramilitary", kind: "yesno" });
  when(yes("clanMember"), { id: "clanName", kind: "organization" });
  when(yes("traveledAbroad"), { id: "countriesVisited", kind: "country", many: true });
  when(yes("organizationMember"), { id: "organizationNames", kind: "organization", many: true });
  when(yes("militaryService"), { id: "militaryCountry", kind: "country" }, { id: "militaryBranch", kind: "text" }, { id: "militaryRank", kind: "text" }, { id: "militarySpecialty", kind: "text" }, { id: "militaryStart", kind: "past" }, { id: "militaryEnd", kind: "past" });

  // Questions that ask to explain a yes
  for (const id of ["visaRefused", "immigrantPetition", "estaDenied", "communicableDisease", "mentalDisorder", "drugAbuse", "arrested", "controlledSubstances", "prostitution", "moneyLaundering", "humanTrafficking", "aidedTrafficking", "relativeTrafficking", "espionage", "terrorism", "terrorismSupport", "terrorismMember", "relativeTerrorism", "genocide", "torture", "politicalKillings", "childSoldiers", "religiousFreedom", "populationControl", "organTransplant", "deportationHearing", "visaFraud", "missedHearing", "overstayed", "removedFromUs", "childCustody", "illegalVoting", "renouncedCitizenship", "exchangeResidence", "publicSchool"]) {
    add({ id, kind: "yesno" });
  }
  for (const id of ["specialSkills", "paramilitary", ...boxes.filter((box) => box.kind === "yesno").map((box) => box.id)]) {
    if (yes(id) && `${id}Explain` in a && !boxes.some((box) => box.id === `${id}Explain`)) add({ id: `${id}Explain`, kind: "explain" });
  }
  // "Add Another" opens the same boxes again.
  const again = (list: string, ids: RegExp, isOpen: boolean) => {
    const entries = isOpen && a[list] ? (JSON.parse(String(a[list])) as Ds160Answers[]) : [];
    const first = boxes.filter((box) => ids.test(box.id));
    const has = (id: string, entry: Ds160Answers) => id !== "otherPassportNumber" || entry.otherPassport === "yes";
    if (list === "otherNationalities" && !first.some((box) => box.id === "otherPassportNumber")) first.push({ id: "otherPassportNumber", kind: "document" });
    entries.forEach((entry, index) => add(...first.filter((box) => has(box.id, entry)).map((box) => ({ ...box, id: `${box.id}~${index + 2}`, source: box.id, entry }))));
  };
  // What was written together goes in one box each.
  for (const box of boxes.filter((item) => item.many)) {
    const count = PARTS[box.id]!(String(a[box.id] ?? "")).length;
    for (let index = 2; index <= count; index += 1) add({ ...box, id: `${box.id}~${index}`, source: box.id });
  }
  again("otherNationalities", /^other(Nationality|Passport|PassportNumber)$/, yes("hasOtherNationality"));
  again("otherUsLicenses", /^usDriverLicense(Number|State)$/, yes("usDriverLicense"));
  again("moreOtherNames", /^other(Names|GivenNames)$/, yes("usedOtherName"));
  again("otherLostPassports", /^lostPassport(Country|Number|Explain)$/, yes("lostPassport"));
  again("otherMilitary", /^military(?!Service)/, yes("militaryService"));
  again("otherCompanions", /^companion/, yes("travelingWithOthers") && !yes("groupTravel"));
  again("otherUsVisits", /^last(Arrival|Stay)/, yes("beenToUs"));
  // The form puts the last visit first, so the boxes are checked against the same order.
  if (yes("beenToUs") && a.otherUsVisits) {
    const visits = [{ lastArrivalDate: a.lastArrivalDate, lastStayDays: a.lastStayDays, lastStayPeriod: a.lastStayPeriod } as Ds160Answers, ...(JSON.parse(String(a.otherUsVisits)) as Ds160Answers[])].sort((x, y) => (String(x.lastArrivalDate) < String(y.lastArrivalDate) ? 1 : -1));
    for (let index = boxes.length - 1; index >= 0; index -= 1) if (/^last(Arrival|Stay)/.test(boxes[index]!.id)) boxes.splice(index, 1);
    visits.forEach((entry, index) => {
      const n = index === 0 ? "" : `~${index + 1}`;
      add({ id: `lastArrivalDate${n}`, kind: "past", source: "lastArrivalDate", entry }, { id: `lastStayPeriod${n}`, kind: PERIOD, source: "lastStayPeriod", entry });
      when(entry.lastStayPeriod !== "hours", { id: `lastStayDays${n}`, kind: "number", source: "lastStayDays", entry });
    });
  }
  again("otherImmediateRelatives", /^relative(Surnames|Name|Relationship|Status)$/, yes("immediateRelativesInUs"));
  again("otherFormerSpouses", /^(formerSpouse(?!Count)|marriage)/, status === "divorced");
  again("otherPreviousJobs", /^previous(?!lyEmployed)/, yes("previouslyEmployed"));
  again("otherSchools", /^school/, yes("attendedSchool"));
  add({ id: "preparerAssisted", kind: ["YES"] }, { id: "preparerOrganization", kind: "organization" }, { id: "preparerRelationship", kind: "text" }, { id: "preparerCity", kind: "city" }, { id: "preparerState", kind: "state" }, { id: "preparerCountry", kind: "country" });
  return boxes;
}

function dateOf(value: string): number | null {
  const match = /^(\d{2})-([A-Z]{3})-(\d{4})$/.exec(value);
  const month = match ? MONTHS.indexOf(match[2]!) : -1;
  if (!match || month < 0 || Number(match[3]) < 1850) return null;
  return Date.UTC(Number(match[3]), month, Number(match[1]));
}

function wrong(box: Box, value: string): string | null {
  const today = Date.now();
  if (Array.isArray(box.kind)) return box.kind.includes(value) ? null : "not in the list";
  switch (box.kind as string) {
    case "yesno": return value === "YES" || value === "NO" ? null : "not yes or no";
    // "Valid characters include A-Z and single spaces in between names."
    case "name": return value.length > 33 ? "over 33" : /^[A-Z]+( [A-Z]+)*$/.test(value) ? null : "characters";
    case "document": return value.length > 20 ? "over 20" : /^[A-Z0-9]*\d[A-Z0-9]*$/.test(value) ? null : "characters";
    case "visa number": return /^([A-Z0-9]{8}|[A-Z0-9]{12})$/.test(value) ? null : "format";
    case "nine digits": return /^\d{9}$/.test(value) ? null : "format";
    case "organization": return value.length > 75 ? "over 75" : /^[A-Z0-9 '&-]+$/.test(value) ? null : "characters";
    case "street": return value.length > 40 ? "over 40" : /^[A-Z0-9#$*%&;!@^?><().',\- ]+$/.test(value) ? null : "characters";
    case "city": case "state": return value.length > 20 ? "over 20" : /^[A-Z0-9 '-]+$/.test(value) ? null : "characters";
    case "postal": return value.length <= 10 && /^[A-Z0-9 -]+$/.test(value) ? null : "format";
    case "usState": return STATES.has(value) ? null : "not in the list";
    case "country": return COUNTRIES.has(value) ? null : "not in the list";
    case "phone": return /^\d{5,15}$/.test(value) ? null : "format";
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 50 ? null : "format";
    // "Cannot be equal to or later than today."
    case "before today": { const date = dateOf(value); return date === null ? "not a date" : date >= Math.floor(today / 86_400_000) * 86_400_000 ? "not before today" : null; }
    case "past": { const date = dateOf(value); return date === null ? "not a date" : date > today ? "in the future" : null; }
    // People answer with the day in Bogotá.
    case "future": { const date = dateOf(value); return date === null ? "not a date" : date < today - 2 * 86_400_000 ? "in the past" : null; }
    case "number": return /^\d{1,15}$/.test(value) ? null : "format";
    case "year": return /^(19|20)\d{2}$/.test(value) ? null : "format";
    case "text": return /^[A-Z0-9 .,'-]+$/.test(value) ? null : "characters";
    case "explain": return value.length > 250 ? "over 250" : /^[A-Z0-9$?.',\- ]+$/.test(value) ? null : "characters";
    default: return null;
  }
}

const letters = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\bINSTITUCION EDUCATIVA\b/g, "IE").replace(/\bUNIVERSIDAD\b/g, "UNIV").replace(/(?<![A-Z0-9])(AND|PERCENT)(?![A-Z0-9])/g, " ").replace(/[^A-Z0-9]/g, "").replace(/S+/g, "S");
const PLAIN: Record<string, string> = { ß: "ss", ø: "o", Ø: "O", ł: "l", Ł: "L" };

/** How many things a person wrote in one box of the page. Written from how people write, and not from the page. */
const PARTS: Record<string, (text: string) => string[]> = Object.fromEntries(
  ([
    ["otherPhones", /[,;/\n]|\s+[yoe]\s+/i], ["otherEmails", /[,;/\s]+(?:[yoe]\s+)?/i], ["visitPlaces", /[,;/\n&+]|\s+[ye]\s+/i], ["organizationNames", /[,;\n](?!\s*(?:s\.?\s?a|ltda)\b)/i],
    ["languages", /,/], ["countriesVisited", /,/], ["permanentResidenceCountry", /,/],
  ] as const).map(([id, sign]) => [id, (text: string) => text.split(sign).filter((part) => (id === "visitPlaces" || id === "organizationNames" ? /[\p{Script=Latin}0-9]/u.test(part) : part.trim()))]),
);

const secondLine = (id: string) => id.replace(/(~\d+)?$/, "2$1");

/** Fills the stand-in with the copy guide and returns everything it would refuse, miss, or not know where to put. */
export function fillForm(pages: CeacPagePayload[], answers: Ds160Answers): FormProblem[] {
  const problems: FormProblem[] = [];
  const rows = new Map<string, string>();
  for (const row of pages.flatMap((page) => page.fields)) {
    if (rows.has(row.id)) problems.push({ code: "twice", box: row.id, value: row.valueEn });
    rows.set(row.id, row.valueEn);
  }
  const boxes = boxesFor(answers);
  const known = new Set(boxes.flatMap((box) => (box.kind === "street" ? [box.id, secondLine(box.id)] : [box.id])));
  for (const [id, value] of rows) if (!known.has(id)) problems.push({ code: "no such box", box: id, value });
  for (const box of boxes) {
    const value = rows.get(box.id);
    const source = box.id === "usContactOrganization" ? "usContactName" : (box.source ?? box.id);
    const given = box.entry ?? answers;
    if (value === undefined || value === "") {
      if (!box.optional) problems.push({ code: value === undefined ? "missing" : "empty", box: box.id, value: String(given[source] ?? "") });
      continue;
    }
    if (value === "DOES NOT APPLY" ? box.notApply : value === "DO NOT KNOW" && box.notKnow) continue;
    const second = rows.get(secondLine(box.id));
    for (const part of box.kind === "street" && second ? [value, second] : [value]) {
      const reason = wrong(box, part);
      if (reason) problems.push({ code: reason, box: box.id, value: part });
    }
    // The form has to get what the person said, not only something with the right shape.
    const said = given[source];
    if (box.kind === "yesno" && typeof said === "string" && said && said.toUpperCase() !== value) problems.push({ code: "another answer", box: box.id, value: `${said} -> ${value}` });
    if ((box.kind === "past" || box.kind === "before today" || box.kind === "future") && typeof said === "string" && (/^\d{4}-\d{2}$/.test(said) ? ![new Date(dateOf(value)!), new Date(dateOf(value)! + 86_400_000)].some((day) => day.toISOString().slice(0, 7) === said) : dateOf(value) !== Date.parse(said))) problems.push({ code: "another date", box: box.id, value: `${said} -> ${value}` });
    if (["name", "street", "organization"].includes(String(box.kind)) && typeof given[source] === "string") {
      const whole = String(given[source]).replace(/°/g, "o").replace(/[ßøØłŁ]/g, (char) => PLAIN[char]!);
      const typed = letters(whole);
      const copied = letters(box.kind === "name" && value.length > 30 ? value.replace(/ \S+$/, "") : `${value} ${second ?? ""}`);
      // A name over 33 letters goes in up to where it fits.
      if (PARTS[source]) {
        if (!typed.includes(copied)) problems.push({ code: "letters lost", box: box.id, value: `${given[source]} -> ${value}` });
      } else if (box.kind === "name" && value.length > 30 ? !typed.startsWith(copied) : typed !== copied) problems.push({ code: "letters lost", box: box.id, value: `${given[source]} -> ${value}` });
    }
  }
  for (const [from, to] of [["passportIssueDate", "passportExpiryDate"], ["previousJobStart", "previousJobEnd"], ["schoolStart", "schoolEnd"], ["marriageDate", "marriageEndDate"], ["militaryStart", "militaryEnd"], ["arrivalDate", "tripEndDate"], ["birthDate", "jobStartDate"]]) {
    for (const [id, value] of rows) {
      if (id.replace(/~\d+$/, "") !== from) continue;
      const end = rows.get(id.replace(from!, to!));
      if (end && dateOf(end)! < dateOf(value)!) problems.push({ code: "ends before it starts", box: id, value: `${value} ${end}` });
    }
  }
  const worked = ["employed", "freelance", "business"].includes(String(answers.previousJobKind));
  if (rows.get("previouslyEmployed") !== (worked ? "YES" : "NO")) problems.push({ code: "wrong past", box: "previouslyEmployed", value: String(answers.previousJobKind) });
  return problems;
}
