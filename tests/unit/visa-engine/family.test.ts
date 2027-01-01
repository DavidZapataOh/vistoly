import { describe, expect, it } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { isParentUnknown, parentUnknownAnswers, RELATIVES_OPTIONS, relativesInUs } from "@/lib/expediente/family";
import { impliedAnswers, screenForField } from "@/lib/expediente/screens";
import { isValidAnswer } from "@/lib/visa-engine/answer-validation";
import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

const row = (answers: Ds160Answers, id: string) =>
  flattenCeacFields(buildCeacPages(answers)).find((item) => item.id === id)?.valueEn;

describe("family answers", () => {
  it("send Do Not Know for a parent the traveler knows nothing about", () => {
    const answers = parentUnknownAnswers("father", true);
    expect(isParentUnknown("father", answers)).toBe(true);
    expect(isParentUnknown("mother", answers)).toBe(false);
    for (const id of ["fatherSurnames", "fatherGivenNames", "fatherBirthDate"]) {
      expect(isValidAnswer(ds160FieldById(id)!, answers[id])).toBe(true);
    }
    expect(row(answers, "fatherSurnames")).toBe("DO NOT KNOW");
    // The form takes these away when there is no name.
    for (const id of ["fatherBirthDate", "fatherInUs"]) expect(row(answers, id)).toBeUndefined();
    expect(isParentUnknown("father", parentUnknownAnswers("father", false))).toBe(false);
  });

  it("read back every choice about relatives", () => {
    for (const option of RELATIVES_OPTIONS) expect(relativesInUs(option.answers)).toBe(option.value);
    expect(relativesInUs({})).toBeNull();
    expect(relativesInUs({ immediateRelativesInUs: "no" })).toBeNull();
  });

  it("ask about the right partner for each marital status", () => {
    const spouse = { spouseSurnames: "RUIZ", formerSpouseSurnames: "PEREZ" };
    expect(row({ ...spouse, maritalStatus: "widowed" }, "spouseSurnames")).toBe("RUIZ");
    expect(row({ ...spouse, maritalStatus: "widowed" }, "spouseSameAddress")).toBeUndefined();
    expect(row({ ...spouse, maritalStatus: "divorced" }, "spouseSurnames")).toBeUndefined();
    expect(row({ ...spouse, maritalStatus: "divorced" }, "formerSpouseSurnames")).toBe("PEREZ");
    expect(row({ ...spouse, maritalStatus: "divorced" }, "marriageEndHow")).toBe("DIVORCE");
    expect(row({ ...spouse, maritalStatus: "single" }, "formerSpouseSurnames")).toBeUndefined();
  });

  it("keep the usual nationality only until there is another answer", () => {
    const screen = screenForField("spouseNationality")!;
    const fields = [ds160FieldById("spouseNationality")!];
    expect(impliedAnswers(screen, fields, {})).toEqual({ spouseNationality: "COL" });
    expect(impliedAnswers(screen, fields, { spouseNationality: "VEN" })).toEqual({});
  });
});
