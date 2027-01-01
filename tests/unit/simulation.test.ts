import { describe, expect, it } from "vitest";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { buildDs160VerificationPdf } from "@/lib/ds160/pdf";
import { formatCeacPhone, formatCeacPlace, formatCeacStreet, formatCeacText } from "@/lib/ds160/format";
import { boxText, withoutDots } from "@/lib/ds160/limits";
import { pendingTexts, TRANSLATIONS_KEY, withTranslations } from "@/lib/ds160/translate";
import { evaluateDs160Coherence } from "@/lib/visa-engine/coherence-ds160";
import { screenIssues } from "@/lib/expediente/wizard";
import { fieldIssue } from "@/lib/visa-engine/answer-validation";
import divipola from "@/lib/geo/divipola-places.json";
import { cityValueForPlace } from "@/lib/geo/places";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { fillForm } from "../simulation/form";
import { nonsense } from "../simulation/sense";
import { simulateTraveler } from "../simulation/traveler";

// SIMULATED_PROFILES=2000 SIMULATED_FIRST=1 runs a bigger group.
const FIRST = Number(process.env.SIMULATED_FIRST ?? 1);
const COUNT = Number(process.env.SIMULATED_PROFILES ?? 200);
const field = (id: string) => US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === id)!;

describe("simulated travelers", () => {
  it("never leave in the guide something the DS-160 refuses, whatever they type", () => {
    const problems: string[] = [];
    for (let seed = FIRST; seed < FIRST + COUNT; seed += 1) {
      const { answers, stuck } = simulateTraveler(seed, true);
      const texts = pendingTexts(US_B1B2_DS160_SCHEMA, answers);
      const translated = { ...answers, [TRANSLATIONS_KEY]: withTranslations(answers, texts, texts) };
      for (const item of stuck) problems.push(`${seed} stuck ${item}`);
      // Two things can be true on a screen and still need fixing: the review stops those.
      const stopped = evaluateDs160Coherence({ ds160: answers }).filter((flag) => flag.severity === "roja").map((flag) => flag.ruleId);
      for (const item of fillForm(buildCeacPages(translated), translated)) {
        if (item.box === "passportExpiryDate" && item.code === "in the past" && stopped.includes("passport_expired")) continue;
        if (item.box === "birthDate" && item.code === "ends before it starts" && stopped.some((rule) => rule.startsWith("date_against_birth"))) continue;
        problems.push(`${seed} ${item.code} ${item.box}: ${JSON.stringify(item.value)}`);
      }
    }
    expect(problems).toEqual([]);
  }, 280_000);

  it("finish the dossier and get a guide the DS-160 accepts", () => {
    const problems: string[] = [];
    const pairs = new Set<string>();
    for (let seed = FIRST; seed < FIRST + COUNT; seed += 1) {
      const { answers, rejected, stuck, seen } = simulateTraveler(seed);
      for (const item of nonsense(seen)) problems.push(`${seed} nonsense ${item}`);
      for (const item of seen) if (item.screen === "previous-job-question") pairs.add(`${String(item.answers.workStatus)} ${String(item.answers.previousJobKind)}`);
      const texts = pendingTexts(US_B1B2_DS160_SCHEMA, answers);
      const translated = { ...answers, [TRANSLATIONS_KEY]: withTranslations(answers, texts, texts) };
      for (const item of stuck) problems.push(`${seed} stuck ${item}`);
      for (const item of rejected) problems.push(`${seed} rejected ${item.id}: ${String(item.value)}`);
      for (const item of fillForm(buildCeacPages(translated), translated)) problems.push(`${seed} ${item.code} ${item.box}: ${item.value}`);
    }
    expect(problems).toEqual([]);
    // Every situation today with every one before, since neither says anything about the other.
    if (COUNT >= 1000) expect(pairs.size).toBe(56);
  }, 280_000);
});

describe("answers that the DS-160 would refuse", () => {
  const future = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);

  it.each([
    ["birthDate", "0202-05-01"],
    ["arrivalDate", "1026-05-01"],
    ["motherBirthDate", future],
    ["marriageDate", future],
    ["lastArrivalDate", future],
    ["schoolStart", future],
    ["visaLostYear", "abcd"],
    ["visaLostYear", "2999"],
    ["surnames", "李"],
    ["givenNames", "🙂"],
    ["homeStreet", "."],
    ["otherPhones", "no me acuerdo"],
    ["otherEmails", "juan"],
    ["usSsn", "hola"],
    ["jobDuties", "x".repeat(251)],
    ["visaRefusedExplain", "x".repeat(251)],
    ["employerName", "x".repeat(76)],
    ["previousJobTitle", "x".repeat(41)],
    ["email", `${"x".repeat(45)}@correo.co`],
    ["homeStreet", "Conjunto Residencial Los Almendros ".repeat(5)],
    ["birthCity", "Villa de San Diego de Ubaté y Alrededores"],
    ["visitPlaces", `Miami, ${"x".repeat(41)}`],
    ["surnames", "Ruiz 2"],
    ["lastStayDays", 1.5],
    ["homePostal", "no tiene"],
    ["homePostal", "05002112345"],
    ["schoolEnd", new Date().toISOString().slice(0, 10)],
    ["militaryEnd", future],
    ["homeStreet", "Calle 李 10"],
    ["homeStreet", "x".repeat(41)],
    ["previousJobEnd", new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10)],
    ["email", "a@b..com"],
    ["email", "juan..p@correo.co"],
    ["otherPhones", ","],
    ["otherPhones", "3001234567 y mi mamá"],
    ["passportNumber", "ABCDEFG"],
    ["nationalId", "no tengo"],
    ["visaNumber", "12345"],
    ["visaNumber", "L123 4567 8"],
    ["usDriverLicenseNumber", "sin número"],
    ["socialInstagram", "Ana Pérez"],
    ["socialOther", "LinkedIn"],
    ["passportIssueCity", "DOES_NOT_APPLY"],
  ])("%s does not accept %s", (id, value) => {
    expect(fieldIssue(field(id), value)).toBeTruthy();
  });

  it.each([
    ["primaryPhone", "+ 57 300 123 4567"],
    ["primaryPhone", "300 123 4567."],
    ["otherPhones", "3001234567 y 604 444 5566"],
    ["otherEmails", "a@b.co, c.d@e.com.co"],
    ["nationalId", "C.C. 1.020.304.050"],
    ["visaNumber", "L1234567"],
    ["visaNumber", "DO_NOT_KNOW"],
    ["spouseBirthCity", "DO_NOT_KNOW"],
    ["socialOther", "LinkedIn anaperez, Threads @ana"],
  ])("%s accepts %s", (id, value) => {
    expect(fieldIssue(field(id), value)).toBeNull();
  });

  it("explains dates in an impossible order", () => {
    const issues = (ids: string[], answers: Record<string, string>) => screenIssues(ids.map(field), answers).map((issue) => issue.id);
    expect(issues(["marriageEndDate"], { marriageDate: "2015-01-01", marriageEndDate: "2010-01-01" })).toEqual(["marriageEndDate"]);
    expect(issues(["passportExpiryDate"], { passportIssueDate: "2024-01-01", passportExpiryDate: "2023-01-01" })).toEqual(["passportExpiryDate"]);
    expect(issues(["arrivalDate"], { arrivalDate: "2020-01-01" })).toEqual(["arrivalDate"]);
    expect(issues(["jobStartDate"], { birthDate: "1990-01-01", jobStartDate: "1980-01-01" })).toEqual(["jobStartDate"]);
    expect(issues(["fatherBirthDate"], { birthDate: "1990-01-01", fatherBirthDate: "1995-01-01" })).toEqual(["fatherBirthDate"]);
  });

  it("knows a person from a company in the boxes they share", () => {
    const name = (value: string, answers: Record<string, string>) => screenIssues([field("payerName")], { payerName: value, ...answers }).length;
    expect(name("Ana 2", { payer: "other" })).toBe(1);
    expect(name("Grupo 2 SAS", { payer: "company" })).toBe(0);
    expect(name("Grupo ".repeat(14), { payer: "company" })).toBe(1);
  });
});

describe("values of the guide", () => {
  it("fits every Colombian town and department without losing letters", () => {
    const names = divipola.places.flatMap((place) => [cityValueForPlace(place), place.department]);
    const cut = names.filter((name) => formatCeacPlace(withoutDots(formatCeacText(name))).cut);
    expect(Array.from(new Set(cut))).toEqual([]);
  });

  it("cuts a long official name where the box ends and says so", () => {
    const answers = { givenNames: "María Fernanda de los Ángeles Guadalupe", surnames: "Ruiz" };
    const row = buildCeacPages(answers).flatMap((page) => page.fields).find((item) => item.id === "givenNames")!;
    expect(fieldIssue(field("givenNames"), answers.givenNames)).toBeNull();
    expect(row.valueEn).toBe("MARIA FERNANDA DE LOS ANGELES GUA");
    expect(row.helperEs).toContain("no cabe completo");
  });

  it("splits a long address into the two lines of the form", () => {
    expect(formatCeacStreet("Calle 10 # 20-30")).toEqual({ lines: ["CALLE 10 # 20-30"], cut: false });
    expect(formatCeacStreet("Cra. 43A #1 Sur-50 Torre 3 Apto 1204 Conjunto Residencial Los Almendros")).toEqual({
      lines: ["CRA. 43A # 1 SUR-50 TORRE 3 APTO 1204", "CONJUNTO RESIDENCIAL LOS ALMENDROS"],
      cut: false,
    });
    expect(formatCeacStreet("palabra ".repeat(20)).cut).toBe(true);
  });

  it("keeps the letters and signs that phones type", () => {
    expect(formatCeacText("O’Brien Strauß Sørensen")).toBe("O'BRIEN STRAUSS SORENSEN");
    expect(formatCeacText("H&M / Éxito")).toBe("H AND M - EXITO");
    expect(formatCeacPhone("+57 (604) 444-5566 ext. 12")).toBe("576044445566");
    expect(boxText("employerName", "Carvajal Tecnología S.A.S., Cali")).toBe("CARVAJAL TECNOLOGIA SAS CALI");
  });

  it("makes the PDF with emojis, other alphabets and very long answers", async () => {
    const row = (id: string, valueEn: string, sourceEs?: string) => ({ id, ceacLabelEn: id, valueEn, helperEs: "", sourceEs });
    const pages = [{ id: "personal-1", titleEn: "Personal", titleEs: "Datos", fields: [row("a", "李小龙"), row("b", "", "Hola 🙁"), row("c", "WORD ".repeat(790)), row("d", "X".repeat(300))] }];
    const bytes = await buildDs160VerificationPdf({ pages: pages as never });
    expect(Buffer.from(bytes).subarray(0, 4).toString()).toBe("%PDF");
  });
});
