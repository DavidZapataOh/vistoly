import { describe, expect, it } from "vitest";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { checklistItems, checklistPatch, DOSSIER_SCREENS, impliedAnswers } from "@/lib/expediente/screens";
import { minimizeDs160ForAi } from "@/lib/visa-engine/ai-review/review";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

const health = DOSSIER_SCREENS.find((screen) => screen.id === "health")!;
const fields = clientFieldsForChapter("antecedentes", {}).filter((field) => health.fields.includes(field.id));
const items = checklistItems(fields);
const find = (answers: Ds160Answers, id: string) => {
  const page = buildCeacPages(answers).find((candidate) => candidate.fields.some((row) => row.id === id));
  return page && { page: page.id, value: page.fields.find((row) => row.id === id)?.valueEn };
};

describe("last questions", () => {
  it("never answer no for someone who has not said so", () => {
    expect(impliedAnswers(health, fields, {})).toEqual({});
    expect(impliedAnswers(health, fields, { drugAbuse: "yes" })).toEqual({ communicableDisease: "no", mentalDisorder: "no" });
    expect(checklistPatch(items, { drugAbuse: "yes" }, "drugAbuse", false)).toEqual({
      communicableDisease: "",
      mentalDisorder: "",
      drugAbuse: "",
    });
    expect(checklistPatch(items, { drugAbuse: "yes", mentalDisorder: "yes" }, "drugAbuse", false)).toEqual({ drugAbuse: "no" });
  });

  it("open a follow-up for every case", () => {
    const all = US_B1B2_DS160_SCHEMA.fields;
    const asked = all.filter((field) => field.chapter === "antecedentes" && field.type === "yesno" && field.required);
    expect(asked).toHaveLength(43);
    for (const item of asked) {
      expect(all.some((field) => field.showIf?.field === item.id && field.showIf.equals === "yes"), item.id).toBe(true);
    }
  });

  it("send each answer to the DS-160 page that asks for it", () => {
    expect(find({ usedOtherName: "no" }, "usedOtherName")).toEqual({ page: "personal-1", value: "NO" });
    expect(find({ permanentResidentElsewhere: "yes", permanentResidenceCountry: "ESP" }, "permanentResidenceCountry")).toEqual({
      page: "personal-2",
      value: "SPAIN",
    });
    expect(find({ lostPassport: "yes", lostPassportNumber: "DO_NOT_KNOW" }, "lostPassportNumber")).toEqual({
      page: "passport",
      value: "DO NOT KNOW",
    });
    expect(find({ estaDenied: "no" }, "estaDenied")?.page).toBe("previous-us-travel");
    expect(find({ militaryService: "yes", militaryBranch: "army" }, "militaryBranch")).toEqual({ page: "previous-work", value: "ARMY" });
    expect(find({ paramilitary: "no" }, "paramilitary")?.page).toBe("previous-work");
    expect(find({ torture: "no" }, "torture")).toEqual({ page: "security", value: "NO" });
    expect(find({}, "hasTelecode")).toEqual({ page: "personal-1", value: "NO" });
  });

  it("keep the explanations away from the review model", () => {
    expect(minimizeDs160ForAi({ arrestedExplain: "Fue en 2010", arrested: "yes" })).toEqual({
      arrestedExplain: "[redacted]",
      arrested: "yes",
    });
  });
});
