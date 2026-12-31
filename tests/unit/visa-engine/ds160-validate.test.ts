import { describe, expect, it } from "vitest";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { DOES_NOT_APPLY, isAnswerValid } from "@/lib/visa-engine/ds160/validate";
import { canMarkDs160Ready, getMissingRequiredFields } from "@/lib/visa-engine/mapping";
import { completeDs160Answers } from "../../helpers/complete-ds160";

function field(id: string) {
  const found = US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === id);
  if (!found) throw new Error(`missing field ${id}`);
  return found;
}

describe("DS-160 answer validation", () => {
  it("rejects blank, malformed, and out-of-schema required values", () => {
    expect(isAnswerValid(field("email"), "no-es-un-correo")).toBe(false);
    expect(isAnswerValid(field("birthDate"), "2020-99-99")).toBe(false);
    expect(isAnswerValid(field("sex"), "Z")).toBe(false);
    expect(isAnswerValid(field("sex"), "X")).toBe(false);
    expect(isAnswerValid(field("primaryPhone"), "abc")).toBe(false);
    expect(isAnswerValid(field("passportNumber"), "!")).toBe(false);
    expect(isAnswerValid(field("surnames"), "   ")).toBe(false);
  });

  it("accepts complete fixture values and explicit Does Not Apply on nationalId", () => {
    const complete = completeDs160Answers();
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, complete)).toEqual([]);
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, complete)).toBe(true);

    const withoutCedula = completeDs160Answers({ nationalId: DOES_NOT_APPLY });
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, withoutCedula)).toEqual([]);
    expect(isAnswerValid(field("nationalId"), "No aplica")).toBe(true);
  });

  it("treats invalid required values as missing so ds160_listo stays blocked", () => {
    const invalid = completeDs160Answers({
      email: "no-es-un-correo",
      birthDate: "2020-99-99",
      sex: "Z",
    });
    const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, invalid).map((item) => item.id);
    expect(missing).toEqual(expect.arrayContaining(["email", "birthDate", "sex"]));
    expect(canMarkDs160Ready(US_B1B2_DS160_SCHEMA, invalid)).toBe(false);
  });

  it("still requires conditional fields when the parent answer makes them visible", () => {
    const married = completeDs160Answers({ maritalStatus: "married" });
    delete married.spouseSurnames;
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, married).some((item) => item.id === "spouseSurnames")).toBe(
      true,
    );
  });
});
