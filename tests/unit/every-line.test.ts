import { describe, expect, it, vi } from "vitest";
import { maskApplicationId, maskSecret, parseCeacMeta } from "@/lib/ds160/ceac-meta";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { formatCeacDate, formatCeacValue } from "@/lib/ds160/format";
import { buildDs160VerificationPdf } from "@/lib/ds160/pdf";
import { pendingTexts, TRANSLATIONS_KEY, translateTexts } from "@/lib/ds160/translate";
import { ageInBogota, bogotaIsoDate, minorHasTurnedAdult } from "@/lib/expediente/adult-age";
import { clientProgress } from "@/lib/expediente/client-schema";
import { copyForRule } from "@/lib/expediente/flag-copy";
import { parseAddMemberPayload } from "@/lib/expediente/payload";
import { isPlaceGroupComplete } from "@/lib/expediente/place-progress";
import { entrySummary, isEntryBlank, isEntryComplete } from "@/lib/expediente/repeat-screens";
import { reviewSectionCopy } from "@/lib/expediente/review-summary";
import { createSaveQueue, savesSettled } from "@/lib/expediente/save-queue";
import { screenLabels, screenTitle } from "@/lib/expediente/screen-copy";
import { DOSSIER_SCREENS, proposedIssueDate, socialMediaAnswer, toggleValue } from "@/lib/expediente/screens";
import { tripNotes } from "@/lib/expediente/trip";
import { withViajero } from "@/lib/expediente/viajero";
import { changePatch, screenAnswers, screenIssues } from "@/lib/expediente/wizard";
import { searchPlaces } from "@/lib/geo/places";
import divipola from "@/lib/geo/divipola-places.json";
import { fieldIssue } from "@/lib/visa-engine/answer-validation";
import { evaluateDs160Coherence, openRedFlags } from "@/lib/visa-engine/coherence-ds160";
import { appliesToEntry, readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { chapterById, fieldsForChapter, isDs160ChapterId, US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { isAnswerValid } from "@/lib/visa-engine/ds160/validate";
import { durationContext } from "@/lib/visa-engine/duration";
import { matchesShowIf, mergeAnswers, prefillFromMrz, visibleFields } from "@/lib/visa-engine/mapping";
import { simulateTraveler } from "../simulation/traveler";

const field = (id: string) => US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === id)!;
const screen = (id: string) => DOSSIER_SCREENS.find((item) => item.id === id)!;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

describe("what the lists say about each entry", () => {
  it.each([
    ["otherPreviousJobs", { previousJobKind: "employed", previousEmployer: "ACME", previousJobTitle: "Contador", previousJobStart: "2018-01-05", previousJobEnd: "2020-12-01" }, ["ACME", "Contador", "ene 2018 – dic 2020"]],
    ["otherPreviousJobs", { previousJobKind: "business", previousEmployer: "Tienda Sol" }, ["Tienda Sol", "Negocio propio", ""]],
    ["otherPreviousJobs", { previousJobKind: "freelance", previousEmployer: "Ana Web", previousJobTitle: "Diseñadora" }, ["Ana Web", "Por tu cuenta · Diseñadora", ""]],
    ["otherSchools", { schoolName: "SENA", schoolCourse: "Sistemas", schoolStart: "2018-02-01" }, ["SENA", "Sistemas", "feb 2018"]],
    ["otherCompanions", { companionName: "Luis", companionSurnames: "Gomez", companionRelationship: "friend" }, ["Luis Gomez", "Amigo o amiga", ""]],
    ["otherUsVisits", { lastArrivalDate: "2019-07-01", lastStayPeriod: "weeks", lastStayDays: 2 }, ["jul 2019", "2 semanas", ""]],
    ["otherUsVisits", { lastArrivalDate: "2019-07-01", lastStayDays: 1 }, ["jul 2019", "1 día", ""]],
    ["otherUsVisits", { lastArrivalDate: "2019-07-01", lastStayPeriod: "hours" }, ["jul 2019", "Menos de un día", ""]],
    ["otherUsVisits", { lastArrivalDate: "2019-07-01", lastStayPeriod: "days" }, ["jul 2019", "", ""]],
    ["otherNationalities", { otherNationality: "ESP", otherPassport: "yes" }, ["España", "Con pasaporte", ""]],
    ["otherNationalities", { otherNationality: "", otherPassport: "no" }, ["", "", ""]],
    ["otherUsLicenses", { usDriverLicenseState: "FL", usDriverLicenseNumber: "D1" }, ["Florida", "D1", ""]],
    ["otherUsLicenses", { usDriverLicenseState: "", usDriverLicenseNumber: "DO_NOT_KNOW" }, ["", "", ""]],
    ["moreOtherNames", { otherGivenNames: "Ana", otherNames: "Ruiz" }, ["Ana Ruiz", "", ""]],
    ["otherLostPassports", { lostPassportCountry: "COL", lostPassportNumber: "AO123456" }, ["Pasaporte de Colombia", "AO123456", ""]],
    ["otherLostPassports", { lostPassportCountry: "", lostPassportNumber: "DO_NOT_KNOW" }, ["", "", ""]],
    ["otherMilitary", { militaryBranch: "navy", militaryCountry: "COL", militaryStart: "2010-01-01", militaryEnd: "2011-01-01" }, ["Armada", "Colombia", "ene 2010 – ene 2011"]],
    ["otherFormerSpouses", { formerSpouseGivenNames: "Luz", formerSpouseSurnames: "Paz", marriageDate: "2010-03-01", marriageEndDate: "2012-04-01" }, ["Luz Paz", "", "mar 2010 – abr 2012"]],
    ["otherImmediateRelatives", { relativeName: "Eva", relativeSurnames: "Ruiz", relativeRelationship: "child", relativeStatus: "citizen" }, ["Eva Ruiz"]],
  ])("%s %#", (listId, entry, expected) => {
    const { title, detail, dates } = entrySummary(listId, entry as Ds160Answers);
    expect([title, detail, dates].slice(0, expected.length)).toEqual(expected);
  });

  it("names every entry and every screen of random people", () => {
    const wrong: string[] = [];
    for (let seed = 7001; seed < 7101; seed += 1) {
      const { answers } = simulateTraveler(seed);
      for (const list of US_B1B2_DS160_SCHEMA.fields.filter((item) => item.type === "repeat")) {
        for (const entry of readEntries(repeatGroup(list.id)!, answers[list.id])) {
          if (!entrySummary(list.id, entry).title) wrong.push(`${seed} ${list.id} without title`);
          if (isEntryBlank(entry) || !isEntryComplete(list.id, entry)) wrong.push(`${seed} ${list.id} unfinished`);
        }
      }
      for (const item of DOSSIER_SCREENS) {
        const words = [screenTitle(item, answers), ...Object.values(screenLabels(item, answers))];
        if (words.some((text) => !text || /undefined|null|NaN/.test(text))) wrong.push(`${seed} ${item.id}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(isEntryBlank({ schoolCountry: "COL", schoolName: " " })).toBe(true);
  });
});

describe("answers and screens", () => {
  it("reads boxes that are marked, unmarked or not answered", () => {
    expect(toggleValue({ labelEs: "", checked: "yes" }, true)).toBe("yes");
    expect(toggleValue({ labelEs: "", checked: "no" }, false)).toBe("yes");
    expect(toggleValue({ labelEs: "", checked: "yes", explicit: true }, false)).toBe("");
    expect([socialMediaAnswer({ socialX: "ana" }), socialMediaAnswer({ usesSocialMedia: "no" }), socialMediaAnswer({})]).toEqual(["yes", "no", ""]);
  });

  it("writes down what the screen proposed", () => {
    const fields = (ids: string[]) => ids.map(field);
    const passport = { passportIssueCountry: "COL", passportExpiryDate: "2032-04-15", birthDate: "1990-01-01" };
    expect(screenAnswers(screen("passport"), fields(["passportIssueDate"]), passport).passportIssueDate).toBe("2022-04-15");
    expect(screenAnswers(screen("us-history"), fields(["beenToUs"]), { hadUsVisa: "no" }).beenToUs).toBe("no");
    expect(proposedIssueDate({ ...passport, passportExpiryDate: "2032-02-29" })).toBeNull();
    expect(proposedIssueDate({ ...passport, passportIssueCountry: "ESP" })).toBeNull();
  });

  it("explains what does not fit", () => {
    const recent = { workStatus: "employed", jobStartDate: ago(300), previousJobKind: "same", birthDate: "1990-01-01" };
    expect(screenIssues([field("previousJobKind")], recent)[0]?.message).toContain("5 años");
    expect(fieldIssue(field("givenNames"), "")).toContain("FNU");
    const many = JSON.stringify(Array.from({ length: 12 }, () => ({ companionName: "Ana", companionSurnames: "Ruiz", companionRelationship: "friend" })));
    expect(fieldIssue(field("otherCompanions"), many)).toContain("solo caben");
    expect(fieldIssue(field("photoRecent"), false)).toBeTruthy();
    expect(fieldIssue(field("surnames"), "DO_NOT_KNOW")).toBeTruthy();
    expect(fieldIssue(field("lastStayDays"), "muchos")).toContain("número entero");
    expect(isAnswerValid(field("surnames"), true)).toBe(false);
    expect(isAnswerValid({ ...field("lastStayDays"), id: "otro" }, 5)).toBe(true);
    expect(isAnswerValid(field("monthlyIncome"), -1)).toBe(false);
  });

  it("explains the boxes that need it", () => {
    expect(tripNotes({ contactSource: "hotel" }).usContactPhone).toContain("hotel");
    expect(tripNotes({}).usContactPhone).toBeUndefined();
    expect(tripNotes({ surnames: "Fernandez de Castro Villavicencio", givenNames: "Maria Fernanda" }).givenNames).toContain("largo");
    expect(tripNotes({ surnames: "Ruiz", givenNames: "Ana" }).givenNames).toBeUndefined();
  });

  it("leaves other jobs alone when none was at home", () => {
    const answers = { otherPreviousJobs: JSON.stringify([{ previousJobKind: "employed", previousEmployerStreet: "Calle 1" }]) };
    expect(changePatch(answers, { homeStreet: "Calle 2" })).toEqual({ homeStreet: "Calle 2" });
  });

  it("knows which places are settled", () => {
    const home = { homeCountry: "COL", homeCity: "Cali", homeState: "Valle del Cauca", homeStreet: "Calle 1" };
    const done = (id: string, answers: Ds160Answers) => isPlaceGroupComplete(US_B1B2_DS160_SCHEMA, id, answers);
    expect([done("homeCity", home), done("homeCity", { ...home, homeStreet: "" }), done("homeCity", { ...home, homeCity: "" }), done("surnames", {})]).toEqual([true, false, false, null]);
    expect(done("birthCity", { birthCountry: "COL", birthCity: "Cali", birthState: "" })).toBe(false);
    expect(done("birthCity", { birthCountry: "COL", birthCity: "Cali", birthState: "DOES_NOT_APPLY" })).toBe(true);
    expect(isPlaceGroupComplete({ ...US_B1B2_DS160_SCHEMA, fields: [] }, "homeCity", home)).toBe(false);
  });

  it("keeps the person when moving between pages", () => {
    expect([withViajero("/a", null), withViajero("/a", "local"), withViajero("/a", "x y"), withViajero("/a?b=1", "x")]).toEqual(["/a", "/a", "/a?viajero=x%20y", "/a?b=1&viajero=x"]);
  });

  it("says where each section stands", () => {
    expect(clientProgress({}).chapters_done).toBe(0);
    expect(reviewSectionCopy(0, 0, 0)).toBe("Todas las secciones están completas");
    expect(reviewSectionCopy(1, 0, 1)).toBe("Falta 1 dato en 1 sección");
    expect(reviewSectionCopy(0, 2, 2)).toBe("2 datos con formato incorrecto en 2 secciones");
    expect(reviewSectionCopy(3, 1, 2)).toBe("Faltan 3 datos. 1 dato con formato incorrecto en 2 secciones");
    expect(copyForRule(null).titleEs).toBe("Punto por revisar");
  });

  it("stops suggesting towns when there are enough", () => {
    const places = divipola.places as Parameters<typeof searchPlaces>[0];
    expect(searchPlaces(places, "san")).toHaveLength(8);
    expect(searchPlaces(places, " ")).toEqual([]);
  });

  it("counts ages with the day in Bogotá", () => {
    expect(ageInBogota("")).toBeNull();
    expect(ageInBogota("2000-06-15", new Date("2020-06-15T03:00:00Z"))).toBe(19);
    expect(minorHasTurnedAdult(undefined)).toBe(false);
    expect(bogotaIsoDate(new Date("2027-01-01T04:00:00Z"))).toBe("2026-12-31");
    expect(durationContext(12).warn).toBe(false);
  });
});

describe("alerts that compare the dossier with the diagnosis", () => {
  const rules = (input: Parameters<typeof evaluateDs160Coherence>[0]) => evaluateDs160Coherence(input).map((flag) => flag.ruleId);

  it("finds every difference", () => {
    expect(rules({ ds160: { passportIssueDate: "2030-02-01", arrivalDate: "2030-01-01" } })).toContain("passport_issued_after_trip");
    expect(rules({ ds160: { travelingWithOthers: "yes" }, scanner: { companion: "solo" } as never })).toContain("companions_vs_scanner_solo");
    expect(rules({ ds160: { travelingWithOthers: "yes" }, scanner: { companion: "family" } as never, group: { memberCount: 1, companionNames: [] } })).toContain("family_companions_missing_from_group");
    expect(rules({ ds160: { visaRefused: "yes" }, scanner: { visaHistory: "none" } as never })).toContain("prior_denial_ds160_vs_scanner");
    expect(rules({ ds160: { arrivalDate: "2030-01-01", stayLengthDays: "400" as never, passportExpiryDate: "2031-01-01" } })).toBeDefined();
    expect(openRedFlags([{ severity: "roja" }, { severity: "ambar" }, { severity: "roja", resolved_at: "x" }, { severity: "roja", resolvedAt: "x" }])).toHaveLength(1);
  });
});

describe("the schema", () => {
  it("finds sections, questions and what each one depends on", () => {
    expect([isDs160ChapterId("foto"), isDs160ChapterId("otra")]).toEqual([true, false]);
    expect(fieldsForChapter("foto").every((item) => item.chapter === "foto")).toBe(true);
    expect(chapterById("foto")?.id).toBe("foto");
    expect(visibleFields(US_B1B2_DS160_SCHEMA, {}).some((item) => item.id === "otherNationality")).toBe(false);
    const filled = (value: unknown) => matchesShowIf({ field: "x" }, { x: value } as Ds160Answers);
    expect([filled(null), filled(true), filled(false), filled(3), filled(NaN), filled("a"), filled(" ")]).toEqual([false, true, false, true, false, true, false]);
    expect([matchesShowIf({ field: "x", notIn: ["a"] }, { x: "a" }), matchesShowIf({ field: "x", notEquals: "a" }, { x: "b" })]).toEqual([false, true]);
    expect(mergeAnswers(null, { a: "1" }, { a: undefined as never, b: "2" })).toEqual({ a: "1", b: "2" });
    expect(prefillFromMrz({} as never).surnames).toBeUndefined();
    const group = { fields: ["a"], context: {}, max: 1 } as never;
    const rule = (showIf: object) => appliesToEntry(group, { id: "b", showIf: { field: "a", ...showIf } } as unknown as Ds160Field, { a: "1" });
    expect([rule({ notIn: ["1"] }), rule({ in: ["1"] }), rule({ notEquals: "1" }), rule({ equals: "1" })]).toEqual([false, true, false, true]);
  });
});

describe("the guide", () => {
  it("writes values that are not plain text", () => {
    expect([formatCeacValue(null), formatCeacValue(true), formatCeacValue(false), formatCeacValue(2.6), formatCeacValue("does_not_apply"), formatCeacValue("2020-01-05")]).toEqual(["", "YES", "NO", "3", "DOES NOT APPLY", "05-JAN-2020"]);
    expect([formatCeacDate("ayer"), formatCeacDate("2020-13-01")]).toEqual(["AYER", "2020-13-01"]);
  });

  it("does not put an end to a school that starts today", () => {
    const today = { birthDate: "2000-01-01", workStatus: "student", employerName: "UdeA", jobStartDate: bogotaIsoDate(), attendedSchool: "no" };
    expect(flattenCeacFields(buildCeacPages(today)).find((row) => row.id === "attendedSchool")?.valueEn).toBe("NO");
  });

  it("prints a page without answers and the name of the traveler", async () => {
    const row = { id: "a", ceacLabelEn: "A", helperEs: "" };
    const bytes = await buildDs160VerificationPdf({
      travelerLabel: "Ana Ruiz",
      pages: [
        { id: "x", titleEn: "Empty", titleEs: "Vacía", fields: [] },
        { id: "y", titleEn: "Full", titleEs: "Llena", fields: [{ ...row, valueEn: "", sourceEs: "Hola" }, { ...row, id: "b", valueEn: "" }] },
      ] as never,
    });
    expect(Buffer.from(bytes).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("hides the application number and refuses a wrong body", () => {
    expect([maskApplicationId("ab"), maskApplicationId("aa00123456"), maskSecret(""), maskSecret("x")]).toEqual(["****", "******3456", "", "••••••••"]);
    expect(parseCeacMeta(3).ok).toBe(false);
    expect(parseAddMemberPayload(3).ok).toBe(false);
  });
});

describe("translation", () => {
  const answer = (texts: unknown, ok = true) => (async () => ({ ok, json: async () => ({ choices: [{ message: { content: JSON.stringify(texts) } }] }) })) as unknown as typeof fetch;

  it("leaves untranslated what came back wrong", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "test");
    const source = { jobDuties: "Vendo ropa desde 2019", schoolCourse: "Sistemas" };
    expect((await translateTexts(source, answer({ jobDuties: "I sell clothes since 2019", schoolCourse: "Systems" }))).english).toEqual({ jobDuties: "I sell clothes since 2019", schoolCourse: "Systems" });
    expect((await translateTexts(source, answer({ jobDuties: "I sell clothes", schoolCourse: "x".repeat(60) }))).english).toEqual({});
    expect((await translateTexts(source, answer({}, false))).english).toEqual({});
    expect((await translateTexts(source, (async () => ({ ok: true, json: async () => ({}) })) as unknown as typeof fetch)).english).toEqual({});
    vi.unstubAllEnvs();
    expect((await translateTexts(source, answer({}))).english).toEqual({});
  });

  it("starts again when the saved translations are broken", () => {
    for (const broken of ["{no", "[1]"]) {
      expect(pendingTexts(US_B1B2_DS160_SCHEMA, { workStatus: "employed", jobDuties: "Vendo ropa", [TRANSLATIONS_KEY]: broken })).toMatchObject({ jobDuties: "Vendo ropa" });
    }
  });
});

describe("saving when the internet fails", () => {
  it("keeps what could not be sent", async () => {
    vi.useFakeTimers();
    const sent: unknown[] = [];
    let fails = true;
    const queue = createSaveQueue(async (_, patch) => {
      sent.push(patch);
      if (fails) throw new Error("offline");
      return { missing: [] };
    }, () => {});
    queue.flush();
    expect(await queue.commit("t", { a: "1" })).toBeNull();
    await savesSettled();
    fails = false;
    expect(await queue.commit("t", { a: "1" })).toEqual({ missing: [] });
    expect(sent).toEqual([{ a: "1" }, { a: "1" }]);
    vi.useRealTimers();
  });
});
