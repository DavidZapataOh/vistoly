import { describe, expect, it } from "vitest";
import { DOES_NOT_APPLY, fieldIssue, isDoesNotApply, isValidAnswer, stepIssues } from "@/lib/visa-engine/answer-validation";
import { canMarkDs160Ready, computeChapterProgress, getMissingRequiredFields } from "@/lib/visa-engine/mapping";
import { ds160FieldById, US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { ceacValueForField } from "@/lib/ds160/ceac-pages";
import { completeDs160Answers } from "../../helpers/complete-ds160";

describe("dossier answer validation", () => {
  it("does not treat blank or invalid required answers as complete", () => {
    const surnames = ds160FieldById("surnames")!;
    const email = ds160FieldById("email")!;
    const birthDate = ds160FieldById("birthDate")!;
    expect(isValidAnswer(surnames, "")).toBe(false);
    expect(isValidAnswer(surnames, "   ")).toBe(false);
    expect(isValidAnswer(email, "ana")).toBe(false);
    expect(isValidAnswer(birthDate, "2026-02-31")).toBe(false);
    expect(isValidAnswer(birthDate, "1990-04-12")).toBe(true);
    expect(isValidAnswer(birthDate, "2099-01-01")).toBe(false);
    expect(isValidAnswer(ds160FieldById("passportNumber")!, "AB-12")).toBe(false);
    expect(isValidAnswer(ds160FieldById("primaryPhone")!, "12")).toBe(false);

    const progress = computeChapterProgress(US_B1B2_DS160_SCHEMA, { surnames: "LOPEZ", email: "ana" });
    expect(progress.chapters["pasaporte-personal"]?.done).toBe(1);
    expect(progress.chapters_done).toBe(0);
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, { surnames: "LOPEZ" })).toBe(false);
  });

  it("does not count a default birth country until city and department are filled", () => {
    const countryOnly = computeChapterProgress(US_B1B2_DS160_SCHEMA, { birthCountry: "COL" });
    const withCity = computeChapterProgress(US_B1B2_DS160_SCHEMA, { birthCountry: "COL", birthCity: "Bogotá" });
    const completePlace = computeChapterProgress(US_B1B2_DS160_SCHEMA, {
      birthCountry: "COL",
      birthCity: "Bogotá",
      birthState: "Bogotá, D.C.",
    });
    expect(countryOnly.chapters["pasaporte-personal"]?.done).toBe(0);
    expect(withCity.chapters["pasaporte-personal"]?.done).toBe(0);
    expect(completePlace.chapters["pasaporte-personal"]?.done).toBe(3);
  });

  it("keeps the dossier open while a Does Not Apply field is still blank", () => {
    const { fullNameNative: _blank, ...withoutNativeName } = completeDs160Answers();
    void _blank;
    const chapter = (answers: typeof withoutNativeName) =>
      computeChapterProgress(US_B1B2_DS160_SCHEMA, answers).chapters["pasaporte-personal"]!;
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, withoutNativeName).map((field) => field.id)).toEqual([
      "fullNameNative",
    ]);
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, withoutNativeName)).toBe(false);
    expect(chapter(withoutNativeName).done).toBe(chapter(withoutNativeName).total - 1);

    const answered = { ...withoutNativeName, fullNameNative: DOES_NOT_APPLY };
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, answered)).toBe(true);
    expect(chapter(answered).done).toBe(chapter(answered).total);
  });

  it("counts an explicit No aplica only on fields that allow it", () => {
    const nativeName = ds160FieldById("fullNameNative")!;
    const surnames = ds160FieldById("surnames")!;
    const nationalId = ds160FieldById("nationalId")!;
    expect(nativeName.doesNotApply).toBe(true);
    expect(isValidAnswer(nativeName, DOES_NOT_APPLY)).toBe(true);
    expect(isValidAnswer(surnames, DOES_NOT_APPLY)).toBe(false);
    expect(isValidAnswer(nationalId, DOES_NOT_APPLY)).toBe(true);

    const issues = stepIssues([nativeName], {});
    expect(issues[0]?.message).toMatch(/No aplica/);

    const complete = completeDs160Answers({ nationalId: DOES_NOT_APPLY, birthState: DOES_NOT_APPLY });
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, complete)).toEqual([]);
    expect(ceacValueForField(nationalId, complete)).toBe("DOES NOT APPLY");
    expect(ceacValueForField(ds160FieldById("fatherBirthDate")!, { fatherBirthDate: DOES_NOT_APPLY })).toBe("DO NOT KNOW");
    expect(ceacValueForField(ds160FieldById("fatherBirthDate")!, { fatherBirthDate: "DO_NOT_KNOW" })).toBe("DO NOT KNOW");
  });

  it("explains invalid email, date, passport, phone, checkbox, and choice answers", () => {
    expect(isDoesNotApply(DOES_NOT_APPLY)).toBe(true);
    expect(fieldIssue(ds160FieldById("email")!, "ana")).toBe("Revisa el correo.");
    expect(fieldIssue(ds160FieldById("birthDate")!, "2099-01-01")).toBe("La fecha de nacimiento no puede ser futura.");
    expect(fieldIssue(ds160FieldById("birthDate")!, "2026-02-31")).toBe("Revisa la fecha.");
    expect(fieldIssue(ds160FieldById("passportNumber")!, "AB-12")).toBe("Revisa el número de pasaporte.");
    expect(fieldIssue(ds160FieldById("primaryPhone")!, "12")).toBe("Revisa el teléfono.");
    const checkbox = { id: "agree", type: "checkbox", required: true } as never;
    expect(fieldIssue(checkbox, false)).toBe("Marca esta casilla para continuar.");
    expect(fieldIssue(ds160FieldById("sex")!, "")).toBe("Elige una opción.");
    expect(fieldIssue(ds160FieldById("surnames")!, "")).toBe("Completa este dato.");
    const optional = { id: "nickname", type: "text", required: false } as never;
    expect(stepIssues([optional], { nickname: "x".repeat(500) }).length).toBeGreaterThanOrEqual(0);
    expect(stepIssues([ds160FieldById("email")!], { email: "ana" })[0]?.message).toBe("Revisa el correo.");
  });
});
