import { describe, expect, it } from "vitest";
import { ceacValueForField } from "@/lib/ds160/ceac-pages";
import { clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { getMissingRequiredFields } from "@/lib/visa-engine/mapping";

const mailing = US_B1B2_DS160_SCHEMA.fields.find((field) => field.id === "mailingSame")!;

describe("mailing address", () => {
  it("has no question of its own", () => {
    expect(clientFieldsForChapter("direccion-contacto", {}).map((field) => field.id)).not.toContain("mailingSame");
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, {}).map((field) => field.id)).not.toContain("mailingSame");
  });

  it("is the home address unless the traveler says otherwise", () => {
    expect(ceacValueForField(mailing, {})).toBe("YES");
    expect(ceacValueForField(mailing, { mailingSame: "no" })).toBe("NO");
  });

  it("is required only when it is different from home", () => {
    const missing = (answers: Record<string, string>) =>
      getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers).map((field) => field.id).filter((id) => id.startsWith("mailing"));
    expect(missing({})).toEqual([]);
    expect(missing({ mailingSame: "no" })).toEqual(["mailingCountry", "mailingStreet", "mailingCity", "mailingState"]);
  });
});

describe("full name in native alphabet", () => {
  const asked = (surnames: string, givenNames = "ANA") =>
    clientFieldsForChapter("pasaporte-personal", { surnames, givenNames }).some((item) => item.id === "fullNameNative");

  it("is asked only when the name uses another alphabet", () => {
    expect(asked("MUÑOZ GÜEMES", "JOSÉ-MARÍA D'ANGELO")).toBe(false);
    expect(asked("王", "ANA")).toBe(true);
    expect(asked("LOPEZ", "Анна")).toBe(true);
    expect(ceacValueForField(US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === "fullNameNative")!, { fullNameNative: "王 安娜" })).toBe("王 安娜");
  });

  it("is not asked and goes to the DS-160 as Does Not Apply", () => {
    const field = US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === "fullNameNative")!;
    expect(clientFieldsForChapter("pasaporte-personal", {}).map((item) => item.id)).not.toContain("fullNameNative");
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, {}).map((item) => item.id)).not.toContain("fullNameNative");
    expect(ceacValueForField(field, {})).toBe("DOES NOT APPLY");
  });
});
