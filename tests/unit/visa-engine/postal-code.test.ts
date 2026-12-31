import { describe, expect, it } from "vitest";
import { ceacValueForField } from "@/lib/ds160/ceac-pages";
import { stepIssues } from "@/lib/visa-engine/answer-validation";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { getMissingRequiredFields } from "@/lib/visa-engine/mapping";

const field = US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === "homePostal")!;

describe("home postal code", () => {
  it("never blocks a traveler who does not know it", () => {
    expect(stepIssues([field], {})).toEqual([]);
    expect(stepIssues([field], { homePostal: "" })).toEqual([]);
    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, {}).map((item) => item.id)).not.toContain("homePostal");
  });

  it("goes to the DS-160 as Does Not Apply when blank and as typed otherwise", () => {
    expect(ceacValueForField(field, {})).toBe("DOES NOT APPLY");
    expect(ceacValueForField(field, { homePostal: " " })).toBe("DOES NOT APPLY");
    expect(ceacValueForField(field, { homePostal: "050021" })).toBe("050021");
  });
});
