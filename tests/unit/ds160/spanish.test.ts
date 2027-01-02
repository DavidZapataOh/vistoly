import { describe, expect, it } from "vitest";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { wizardSteps } from "@/lib/expediente/wizard";
import { completeDs160Answers } from "../../helpers/complete-ds160";
import { simulateTraveler } from "../../simulation/traveler";

const rowsOf = (answers: Parameters<typeof buildCeacPages>[0]) => buildCeacPages(answers).flatMap((page) => page.fields);

describe("the guide in Spanish", () => {
  it("has a question and an answer for every box, and every correction opens its question", () => {
    const problems = new Set<string>();
    for (let seed = 0; seed < 120; seed += 1) {
      const { answers } = simulateTraveler(seed);
      for (const row of rowsOf(answers)) {
        if (!row.questionEs || row.questionEs.includes("undefined")) problems.add(`${row.id} has no question`);
        if (row.valueEn && !row.answerEs && !row.id.startsWith("preparer") && !/Street2|Address2/.test(row.id)) problems.add(`${row.id} has no answer`);
        if (/^[a-z]+_[a-z_]+$|^[A-Z]{3}$|^\d{4}-\d\d/.test(row.answerEs ?? "") && !/Flight|State|User/.test(row.id)) problems.add(`${row.id} reads ${row.answerEs}`);
        if (!row.editHref) continue;
        const [, chapter, question] = /^\/expediente\/([^?]+)\?pregunta=(\w+)&desde=guia$/.exec(row.editHref)!;
        const steps = wizardSteps(chapter!, clientFieldsForChapter(chapter!, answers));
        if (!steps.some((step) => step.screen.fields.includes(question!))) problems.add(`${row.id} opens nothing (${question})`);
      }
    }
    expect([...problems]).toEqual([]);
  }, 30_000);

  it("says what the traveler answered and how it goes in the form", () => {
    const rows = rowsOf({ ...completeDs160Answers(), workStatus: "business", jobStartDate: "2018-03", monthlyIncome: "3500000", traveledAbroad: "yes", countriesVisited: "BOL,ARG" });
    const row = (id: string) => rows.find((item) => item.id === id);
    expect(row("birthDate")).toMatchObject({ questionEs: "Fecha de nacimiento", answerEs: "12 de abril de 1990", entry: "date" });
    expect(row("maritalStatus")).toMatchObject({ answerEs: "Soltero o soltera", valueEn: "SINGLE", entry: "list" });
    expect(row("jobStartDate")).toMatchObject({ answerEs: "marzo de 2018, sin el día" });
    expect(row("monthlyIncome")?.answerEs).toBe("$3.500.000");
    expect(row("countriesVisited~2")).toMatchObject({ answerEs: "Argentina", valueEn: "ARGENTINA" });
    expect(row("attendedSchool")).toMatchObject({ questionEs: "¿Estudiaste bachillerato o algo más?", answerEs: "No", entry: "mark" });
  });

  it("offers no correction for what Vistoly filled in", () => {
    const rows = rowsOf(completeDs160Answers());
    for (const id of ["passportType", "homePostal", "tripPurposeVisa", "fullNameNative"]) expect(rows.find((item) => item.id === id)?.editHref).toBeUndefined();
  });
});
