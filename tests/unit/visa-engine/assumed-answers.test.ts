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
