import { describe, expect, it } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { pendingTexts, TRANSLATIONS_KEY, withTranslations } from "@/lib/ds160/translate";
import { parseAnswersPayload } from "@/lib/expediente/payload";
import { changePatch } from "@/lib/expediente/wizard";
import { MAX_LIST_LENGTH, OLD_TEXT, readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { getMissingRequiredFields } from "@/lib/visa-engine/mapping";

const JOB = {
  previousJobKind: "employed",
  previousEmployer: "Panadería Ñoña",
  previousEmployerCountry: "COL",
  previousEmployerStreet: "Calle 1",
  previousEmployerCity: "Cali",
  previousEmployerState: "Valle del Cauca",
  previousEmployerPhone: "3001234567",
  previousJobTitle: "Cajera",
  previousSupervisor: "DO_NOT_KNOW",
  previousSupervisorSurnames: "DO_NOT_KNOW",
  previousJobStart: "2019-01-01",
  previousJobEnd: "2020-01-01",
  previousJobDuties: "Atendía la caja",
};
const withJobs = (otherPreviousJobs: string) => ({ ...JOB, previouslyEmployed: "yes", otherPreviousJobs });
const missing = (value: string) =>
  getMissingRequiredFields(US_B1B2_DS160_SCHEMA, withJobs(value)).map((field) => field.id).filter((id) => /job|employ/i.test(id) && /revious/.test(id));

describe("answers the DS-160 repeats", () => {
  it("asks to finish an entry that was started, and never for another one", () => {
    expect(missing("")).toEqual([]);
    expect(missing(JSON.stringify([JOB]))).toEqual([]);
    expect(missing(JSON.stringify([{ ...JOB, previousJobTitle: "" }]))).toEqual(["otherPreviousJobs"]);
  });

  it("keeps what was written in the old single box until its questions are answered", () => {
    expect(readEntries(repeatGroup("otherPreviousJobs")!, "Éxito, cajero, 2015")).toEqual([{ [OLD_TEXT]: "Éxito, cajero, 2015" }]);
    expect(missing("Éxito, cajero, 2015")).toEqual(["otherPreviousJobs"]);
    expect(missing(JSON.stringify([{ ...JOB, [OLD_TEXT]: "Éxito" }]))).toEqual([]);
  });

  it("gives each entry its own boxes and its own translation", () => {
    const answers = withJobs(JSON.stringify([{ ...JOB, previousEmployer: "Éxito", previousJobDuties: "Vendía ropa" }, { previousJobKind: "employed", previousEmployer: "Ara" }]));
    const texts = pendingTexts(US_B1B2_DS160_SCHEMA, answers);
    expect(texts).toMatchObject({ previousJobDuties: "Atendía la caja", "previousJobDuties~2": "Vendía ropa" });
    const translated = { ...answers, [TRANSLATIONS_KEY]: withTranslations(answers, texts, { "previousJobDuties~2": "I sold clothes" }) };
    const rows = new Map(flattenCeacFields(buildCeacPages(translated)).map((row) => [row.id, row]));
    expect(rows.get("previousEmployer~2")).toMatchObject({ valueEn: "EXITO", ceacLabelEn: "Employer Name (2)", ceacPageId: "previous-work" });
    expect(rows.get("previousJobDuties~2")!.valueEn).toBe("I SOLD CLOTHES");
    // Nothing of the first job fills the blanks of another one.
    expect(rows.get("previousJobTitle~3")!.valueEn).toBe("");
  });

  it("counts former spouses and says when one died", () => {
    const answers = { maritalStatus: "divorced", otherFormerSpouses: JSON.stringify([{ marriageEndHow: "Death" }, {}]) };
    const value = (id: string) => flattenCeacFields(buildCeacPages(answers)).find((row) => row.id === id)?.valueEn;
    expect([value("formerSpouseCount"), value("marriageEndHow"), value("marriageEndHow~2"), value("marriageEndHow~3")]).toEqual(["3", "DIVORCE", "DEATH", "DIVORCE"]);
  });

  it("lets only these lists be long", () => {
    const text = "x".repeat(2001);
    expect(parseAnswersPayload({ answers: { otherPreviousJobs: text } }).ok).toBe(true);
    expect(parseAnswersPayload({ answers: { jobDuties: text } }).ok).toBe(false);
    expect(parseAnswersPayload({ answers: { otherPreviousJobs: "x".repeat(MAX_LIST_LENGTH + 1) } }).ok).toBe(false);
  });

  it("says that an owner had no boss instead of leaving those boxes empty", () => {
    const shop = { ...JOB, previousJobKind: "business", previousJobTitle: "", previousSupervisor: "", previousSupervisorSurnames: "" };
    const answers = { ...shop, previouslyEmployed: "yes", otherPreviousJobs: JSON.stringify([{ ...shop, previousJobKind: "freelance", previousJobTitle: "Electricista" }]) };
    expect(missing(JSON.stringify([shop]))).toEqual([]);
    const value = (id: string) => flattenCeacFields(buildCeacPages(answers)).filter((row) => row.id === id).map((row) => row.valueEn);
    expect(value("previousJobTitle")).toEqual(["OWNER"]);
    expect(value("previousSupervisor")).toEqual(["DO NOT KNOW"]);
    expect(value("previousSupervisorSurnames~2")).toEqual(["DO NOT KNOW"]);
    expect(value("previousJobTitle~2")).toHaveLength(1);
  });

  it("keeps an earlier job done at home at the corrected address", () => {
    const mine = { ...JOB, previousJobKind: "freelance", previousWorkFromHome: "yes" };
    const answers = { ...mine, otherPreviousJobs: JSON.stringify([mine, JOB]) };
    const patch = changePatch(answers, { homeStreet: "Calle 99" });
    expect(patch.previousEmployerStreet).toBe("Calle 99");
    expect(JSON.parse(String(patch.otherPreviousJobs)).map((job: Record<string, string>) => job.previousEmployerStreet)).toEqual(["Calle 99", "Calle 1"]);
  });
});
