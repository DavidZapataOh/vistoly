import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { pendingTexts } from "@/lib/ds160/translate";
import { copyForRule } from "@/lib/expediente/flag-copy";
import { optionsFor } from "@/lib/expediente/options";
import { proposedIssueDate, toggleFor, DOSSIER_SCREENS } from "@/lib/expediente/screens";
import { tripLabels } from "@/lib/expediente/trip";
import { changePatch, hiddenScreenFields, screenIssues } from "@/lib/expediente/wizard";
import { exactPlace, searchCountries, searchPlaces } from "@/lib/geo/places";
import countries from "@/lib/geo/countries.json";
import divipola from "@/lib/geo/divipola-places.json";
import { evaluateDs160Coherence } from "@/lib/visa-engine/coherence-ds160";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { getMissingRequiredFields, isFieldVisible, prefillFromScanner } from "@/lib/visa-engine/mapping";
import { completeDs160Answers } from "../helpers/complete-ds160";

const field = (id: string) => US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === id)!;
const after = (answers: Ds160Answers, change: Ds160Answers): Ds160Answers => ({ ...answers, ...changePatch(answers, change) });
const rows = (answers: Ds160Answers) => Object.fromEntries(flattenCeacFields(buildCeacPages(answers)).map((row) => [row.id, row.valueEn]));
const values = (id: string, screen: string, answers: Ds160Answers) => optionsFor(field(id), screen, answers).map((option) => option.value);
const issues = (ids: string[], answers: Ds160Answers) => screenIssues(ids.map(field), answers).map((issue) => issue.id);
const flags = (answers: Ds160Answers) => evaluateDs160Coherence({ ds160: answers }).map((flag) => flag.ruleId);
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const list = (entries: Ds160Answers[]) => JSON.stringify(entries);

describe("places", () => {
  const places = divipola.places as Parameters<typeof exactPlace>[0];
  const options = (countries as string[][]).map(([code, name]) => ({ code: code!, name: name! })) as Parameters<typeof searchCountries>[0];

  it("puts the town that was written first", () => {
    for (const town of ["cali", "pasto", "buga", "bello"]) expect(searchPlaces(places, town)[0]!.name.toLowerCase()).toContain(town);
    expect(exactPlace(places, "medellin")?.department).toBe("Antioquia");
    // Several departments have one, so the traveler has to choose.
    expect(exactPlace(places, "Villanueva")).toBeNull();
    expect(exactPlace(places, "")).toBeNull();
  });

  it.each([["Inglaterra", "GBR"], ["Escocia", "GBR"], ["Holanda", "NLD"], ["EEUU", "USA"], ["EE. UU.", "USA"], ["República Checa", "CZE"], ["Birmania", "MMR"], ["Níger", "NER"], ["Nigeria", "NGA"]])("finds %s", (text, code) => {
    expect(searchCountries(options, text)[0]?.code).toBe(code);
  });

  it("names countries like the list of the form", () => {
    expect(rows({ nationality: "KOR" }).nationality).toBe("KOREA, REPUBLIC OF (SOUTH)");
    expect(rows({ nationality: "COL", passportNumber: "AO123456", passportIssueCountry: "ESP" })).toMatchObject({ passportAuthority: "COLOMBIA", passportIssueCountry: "SPAIN" });
  });
});

describe("one box for each thing", () => {
  it("splits what people write together", () => {
    const guide = rows({ usedOtherPhone: "yes", otherPhones: "300 123 4567 y 604 444 5566", usedOtherEmail: "yes", otherEmails: "a@b.co / c@d.co", organizationMember: "yes", organizationNames: "Fundación Sol, S.A., Gremio Uno" });
    expect([guide.otherPhones, guide["otherPhones~2"]]).toEqual(["3001234567", "6044445566"]);
    expect([guide.otherEmails, guide["otherEmails~2"]]).toEqual(["a@b.co", "c@d.co"]);
    expect([guide.organizationNames, guide["organizationNames~2"], guide["organizationNames~3"]]).toEqual(["FUNDACION SOL SA", "GREMIO UNO", undefined]);
  });

  it("puts each social network in its question", () => {
    const guide = rows({ socialInstagram: "@ana", socialTikTok: "ana.t", socialOther: "anap en LinkedIn, Threads ana3" });
    expect([guide.socialPlatform, guide["socialPlatform~2"], guide["socialUser~2"]]).toEqual(["INSTAGRAM", "LINKEDIN", "anap"]);
    expect([guide.otherWebsites, guide.otherWebsitePlatform, guide["otherWebsitePlatform~2"], guide["otherWebsiteUser~2"]]).toEqual(["YES", "TIKTOK", "THREADS", "ana3"]);
    expect(rows({ socialTikTok: "ana.t" })).toMatchObject({ socialPlatform: "NONE", otherWebsites: "YES" });
    expect(rows({ usesSocialMedia: "no", socialInstagram: "vieja" })).toMatchObject({ socialPlatform: "NONE", otherWebsites: "NO" });
  });

  it("opens the boxes of every other license, name, passport, service and nationality", () => {
    const guide = rows({
      beenToUs: "yes", usDriverLicense: "yes", otherUsLicenses: list([{ usDriverLicenseNumber: "D1", usDriverLicenseState: "FL" }]),
      usedOtherName: "yes", moreOtherNames: list([{ otherNames: "Ruiz", otherGivenNames: "Ana" }]),
      lostPassport: "yes", otherLostPassports: list([{ lostPassportCountry: "COL", lostPassportNumber: "DO_NOT_KNOW" }]),
      militaryService: "yes", otherMilitary: list([{ militaryBranch: "navy", militaryCountry: "COL" }]),
      hasOtherNationality: "yes", otherNationalities: list([{ otherNationality: "ESP", otherPassport: "no" }]),
    });
    expect(guide).toMatchObject({ "usDriverLicenseState~2": "FLORIDA", "otherNames~2": "RUIZ", "lostPassportNumber~2": "DO NOT KNOW", "militaryBranch~2": "NAVY", "otherNationality~2": "SPAIN" });
    expect(guide["otherPassportNumber~2"]).toBeUndefined();
  });
});

describe("trip", () => {
  it("keeps the return date of the tickets", () => {
    const ticket = { arrivalDate: "2030-06-01", tripEndDate: "2030-06-15", stayLengthDays: 14, specificPlans: "yes" };
    expect(after(ticket, { arrivalDate: "2030-06-05" })).toMatchObject({ tripEndDate: "2030-06-15", stayLengthDays: 10 });
    expect(after({ ...ticket, specificPlans: "no" }, { arrivalDate: "2030-06-05" }).tripEndDate).toBe("2030-06-19");
  });

  it("forgets the address and the phone of a place that changed", () => {
    const hotel = { stayType: "hotel", stayName: "Hilton", usStreet: "1 Main St", usCity: "Miami", usState: "FL", contactSource: "hotel", usContactPhone: "3055550100" };
    expect(after(hotel, { stayType: "host" })).toMatchObject({ stayName: "", usStreet: "", usCity: "" });
    expect(after(hotel, { stayName: "Hilton Miami" }).usContactPhone).toBe("3055550100");
    expect(after(hotel, { stayName: "Marriott" }).usContactPhone).toBe("");
  });

  it("sends a company that invites to the organization box", () => {
    const guide = rows(after({ usContactName: "" }, { contactSource: "company" }));
    expect(guide.usContactRelationship).toBe("BUSINESS ASSOCIATE");
    expect(rows({ contactSource: "company", usContactRelationship: "company", usContactName: "Expo 2030" })).toMatchObject({ usContactOrganization: "EXPO 2030", usContactName: "DO NOT KNOW" });
  });

  it("does not take the diagnosis as an employer that pays", () => {
    expect(prefillFromScanner({ funding: "employer" } as never).payer).toBeUndefined();
    expect(flags({ payer: "employer", workStatus: "student" })).toContain("payer_employer_without_job");
    expect(flags({ payer: "employer", workStatus: "employed" })).not.toContain("payer_employer_without_job");
  });

  it("asks how many of the unit that was chosen", () => {
    const label = (lastStayPeriod: string) => tripLabels({ lastStayPeriod }).lastStayDays;
    expect(["", "days", "weeks", "months", "years"].map(label)).toEqual(["¿Cuántos días?", "¿Cuántos días?", "¿Cuántas semanas?", "¿Cuántos meses?", "¿Cuántos años?"]);
  });

  it("puts the last visit first and refuses impossible ones", () => {
    const visits = { beenToUs: "yes", lastArrivalDate: "2015-01-01", lastStayDays: 2, lastStayPeriod: "weeks", otherUsVisits: list([{ lastArrivalDate: "2020-01-01", lastStayPeriod: "hours" }]) };
    const guide = rows(visits);
    expect(guide).toMatchObject({ lastArrivalDate: "01-JAN-2020", lastStayPeriod: "LESS THAN 24 HOURS", "lastArrivalDate~2": "01-JAN-2015", "lastStayDays~2": "2", "lastStayPeriod~2": "WEEK(S)" });
    expect(guide.lastStayDays).toBeUndefined();
    expect(issues(["otherUsVisits"], { ...visits, otherUsVisits: list([{ lastArrivalDate: "2015-01-01", lastStayPeriod: "days", lastStayDays: 1 }]) })).toEqual(["otherUsVisits"]);
    expect(issues(["lastStayDays"], { lastArrivalDate: ago(10), lastStayDays: 3, lastStayPeriod: "months" })).toEqual(["lastStayDays"]);
  });

  it("turns the fingerprints question around for old visas and children", () => {
    const screen = DOSSIER_SCREENS.find((item) => item.id === "past-visa")!;
    const label = (answers: Ds160Answers) => toggleFor(screen, "visaTenPrinted", answers)!.checked;
    expect(label({ visaIssueDate: "2018-05-01", birthDate: "1980-01-01" })).toBe("no");
    expect(label({ visaIssueDate: "2004-05-01", birthDate: "1980-01-01" })).toBe("yes");
    expect(label({ visaIssueDate: "2018-05-01", birthDate: "2010-01-01" })).toBe("yes");
  });
});

describe("family", () => {
  it("only offers a spouse to someone who has one", () => {
    for (const id of ["payerRelationship", "companionRelationship", "relativeRelationship", "usContactRelationship"]) {
      expect(values(id, "", { maritalStatus: "single" })).not.toContain("spouse");
      expect(values(id, "", { maritalStatus: "common_law" })).toContain("spouse");
    }
    const changed = after({ maritalStatus: "married", payerRelationship: "spouse", otherCompanions: list([{ companionRelationship: "spouse", companionName: "Luis" }]) }, { maritalStatus: "single" });
    expect(changed.payerRelationship).toBe("");
    expect(JSON.parse(String(changed.otherCompanions))).toEqual([{ companionRelationship: "", companionName: "Luis" }]);
  });

  it("asks nothing else about a parent without any name", () => {
    const unknown = after({ fatherSurnames: "DO_NOT_KNOW", fatherBirthDate: "" }, { fatherGivenNames: "DO_NOT_KNOW" });
    expect(unknown).toMatchObject({ fatherBirthDate: "DO_NOT_KNOW", fatherInUs: "no" });
    expect(after({}, { fatherSurnames: "DO_NOT_KNOW" }).fatherInUs).toBeUndefined();
  });

  it("finds a partner in the United States who was left out", () => {
    expect(flags({ maritalStatus: "married", spouseSameAddress: "no", spouseAddressCountry: "USA", immediateRelativesInUs: "no" })).toContain("partner_in_us_missing");
    expect(flags({ usContactRelationship: "relative", immediateRelativesInUs: "no", otherRelativesInUs: "no" })).toContain("relative_contact_missing");
  });

  it("asks a separated person about the spouse", () => {
    expect(isFieldVisible(field("spouseSurnames"), { maritalStatus: "separated" })).toBe(true);
    expect(isFieldVisible(field("formerSpouseSurnames"), { maritalStatus: "separated" })).toBe(false);
  });

  it("refuses a marriage of children", () => {
    expect(issues(["marriageDate"], { birthDate: "1990-01-01", marriageDate: "1995-01-01" })).toEqual(["marriageDate"]);
    expect(issues(["spouseBirthDate"], { spouseBirthDate: ago(1000) })).toEqual(["spouseBirthDate"]);
  });
});

describe("work and studies", () => {
  it("starts every other occupation blank", () => {
    const job = { workStatus: "employed", employerName: "ACME", jobTitle: "Contador", employerStreet: "Calle 1", monthlyIncome: 3 };
    expect(after(job, { workStatus: "business" })).toMatchObject({ employerName: "", jobTitle: "", employerStreet: "", monthlyIncome: "" });
    expect(after(job, { workStatus: "employed" }).employerName).toBe("ACME");
    expect(after({ previousJobKind: "employed", previousEmployer: "ACME" }, { previousJobKind: "business" }).previousEmployer).toBe("");
  });

  it("keeps the place of the job that becomes the first one", () => {
    const first = { previousJobKind: "business", previousWorkFromHome: "yes", previousEmployerStreet: "Calle 1", homeStreet: "Calle 1" };
    const promoted = after(first, { previousJobKind: "employed", previousWorkFromHome: "", previousEmployer: "ACME", previousEmployerStreet: "Calle 9" });
    expect(promoted).toMatchObject({ previousEmployerStreet: "Calle 9", previousEmployer: "ACME", previouslyEmployed: "yes" });
  });

  it("offers the home address only to who works for themselves", () => {
    const home = { homeStreet: "Calle 1", homeCity: "Cali", homeState: "Valle", primaryPhone: "3001234567" };
    expect(hiddenScreenFields("workplace", { ...home, workStatus: "employed" }).has("workFromHome")).toBe(true);
    expect(hiddenScreenFields("workplace", { ...home, workStatus: "business" }).has("workFromHome")).toBe(false);
    expect(hiddenScreenFields("workplace", { ...home, homeState: "", workStatus: "business" }).has("workFromHome")).toBe(true);
  });

  it("does not accept nothing before when today's job is recent", () => {
    const recent = { workStatus: "employed", jobStartDate: ago(400), birthDate: "1990-01-01" };
    expect(values("previousJobKind", "previous-job-question", recent)).not.toContain("same");
    expect(values("previousJobKind", "previous-job-question", { ...recent, jobStartDate: ago(4000) })).toContain("same");
    expect(after({ ...recent, jobStartDate: ago(4000), previousJobKind: "same" }, { jobStartDate: ago(400) }).previousJobKind).toBe("");
  });

  it("counts the school of today and calls high school by its name", () => {
    const student = { birthDate: "2008-01-01", workStatus: "student", employerName: "Colegio Sol", jobStartDate: "2020-01-15", jobDuties: "Bachillerato, grado once", attendedSchool: "no" };
    expect(rows(student)).toMatchObject({ attendedSchool: "YES", schoolName: "COLEGIO SOL", schoolCourse: "ACADEMIC", schoolStart: "15-JAN-2020" });
    expect(pendingTexts(US_B1B2_DS160_SCHEMA, student)).not.toHaveProperty("schoolCourse");
    expect(rows({ ...student, birthDate: ago(2000) }).attendedSchool).toBe("NO");
  });

  it("gives children options of their age", () => {
    const child = { birthDate: ago(2500) };
    expect(values("workStatus", "work-status", child)).toEqual(["student", "unemployed"]);
    expect(values("maritalStatus", "marital", child)).toEqual(["single"]);
    expect(values("previousJobKind", "previous-job-question", child)).toEqual(["student", "same"]);
  });
});

describe("passport and review", () => {
  it("proposes no issue date from before birth", () => {
    const answers = { passportIssueCountry: "COL", passportExpiryDate: "2032-04-15" };
    expect(proposedIssueDate({ ...answers, birthDate: "1990-01-01" })).toBe("2022-04-15");
    expect(proposedIssueDate({ ...answers, birthDate: "2024-01-01" })).toBeNull();
  });

  it("refuses the same nationality twice and a case without its number", () => {
    expect(issues(["otherNationality"], { nationality: "COL", otherNationality: "COL" })).toEqual(["otherNationality"]);
    expect(issues(["permanentResidenceCountry"], { nationality: "COL", permanentResidenceCountry: "ESP, COL" })).toEqual(["permanentResidenceCountry"]);
    expect(issues(["usSsn"], { hasUsNumbers: "yes" })).toEqual(["usSsn"]);
  });

  it("finds optional answers that are badly written, and lets the photo wait", () => {
    const missing = (change: Ds160Answers) => getMissingRequiredFields(US_B1B2_DS160_SCHEMA, completeDs160Answers(change)).map((item) => item.id);
    expect(missing({ secondaryPhone: "abc" })).toEqual(["secondaryPhone"]);
    expect(missing({ photoLater: "yes", photoRecent: false })).toEqual([]);
  });

  it("stops a trip in the past and lets a passport live its last day", () => {
    const today = new Date("2027-03-10T02:00:00Z");
    const found = (ds160: Ds160Answers) => evaluateDs160Coherence({ ds160, today }).map((flag) => flag.ruleId);
    expect(found({ arrivalDate: "2027-01-01" })).toContain("arrival_in_past");
    expect(found({ passportExpiryDate: "2027-03-09" })).not.toContain("passport_expired");
    expect(found({ passportExpiryDate: "2027-03-08" })).toContain("passport_expired");
  });
});

describe("found with random people", () => {
  it("always leaves a way forward when something started today", () => {
    for (const [start, end] of [["schoolStart", "schoolEnd"], ["previousJobStart", "previousJobEnd"]] as const) {
      expect(issues([start], { [start]: ago(0) })).toEqual([start]);
      expect(issues([start, end], { [start]: ago(2), [end]: ago(2) })).toEqual([]);
    }
  });

  it("keeps a phone written with the dashes of a date", () => {
    expect(rows({ secondaryPhone: "7110-27-43", primaryPhone: "3001-12-12" })).toMatchObject({ secondaryPhone: "71102743", primaryPhone: "30011212" });
  });

  it("does not open a box for a loose sign", () => {
    const guide = rows({ specificPlans: "yes", visitPlaces: "Miami, - & Orlando" });
    expect([guide.visitPlaces, guide["visitPlaces~2"], guide["visitPlaces~3"]]).toEqual(["MIAMI", "ORLANDO", undefined]);
  });

  it("finds what a student studies after an abbreviation", () => {
    const student = { birthDate: "2008-01-01", workStatus: "student", employerName: "UdeA", jobStartDate: "2025-01-15", attendedSchool: "no" };
    expect(pendingTexts(US_B1B2_DS160_SCHEMA, { ...student, jobDuties: "1.er semestre de derecho" }).schoolCourse).toBe("er semestre de derecho");
    expect(pendingTexts(US_B1B2_DS160_SCHEMA, { ...student, jobDuties: "...!" }).schoolCourse).toBe("Estudios");
  });
});

describe("found with every combination", () => {
  it("asks again what a corrected birth date makes impossible", () => {
    const adult: Ds160Answers = { birthDate: "1990-04-12", maritalStatus: "divorced", workStatus: "employed", previousJobKind: "business", previouslyEmployed: "yes" };
    const child = after(adult, { birthDate: ago(365 * 8) });
    expect([child.maritalStatus, child.workStatus, child.previousJobKind, child.previouslyEmployed]).toEqual(["", "", "", ""]);
    const grown = after({ birthDate: ago(365 * 8), workStatus: "student", jobStartDate: ago(200), previousJobKind: "same" }, { birthDate: "2005-01-01" });
    expect([grown.workStatus, grown.previousJobKind]).toEqual(["student", ""]);
    const sameLife = after(adult, { birthDate: "1991-04-12" });
    expect(sameLife).toEqual({ ...adult, birthDate: "1991-04-12" });
  });

  it("says which date is wrong and opens that question", () => {
    const answers = completeDs160Answers({ birthDate: "1990-04-12", workStatus: "employed", jobStartDate: "1980-01-01" });
    const rule = flags(answers).find((id) => id.startsWith("date_against_birth"));
    expect(rule).toBe("date_against_birth:jobStartDate");
    expect(copyForRule(rule)).toMatchObject({ chapter: "trabajo-estudios", fieldId: "jobStartDate", detailEs: expect.stringContaining(field("jobStartDate").labelEs) });
  });

  it("has words for every rule", () => {
    const rules = readFileSync("lib/visa-engine/coherence-ds160.ts", "utf8").match(/ruleId: "[a-z0-9_]+"/g)!.map((text) => text.split('"')[1]!);
    expect(rules.length).toBeGreaterThan(20);
    expect(rules.filter((rule) => copyForRule(rule).titleEs === "Punto por revisar")).toEqual([]);
  });
});
