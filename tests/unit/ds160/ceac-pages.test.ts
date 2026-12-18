import { describe, expect, it } from "vitest";
import {
  CEAC_PAGE_IDS,
  PREPARER_ASSISTED_QUESTION,
  PREPARER_ORGANIZATION,
  PREPARER_RELATIONSHIP,
  buildCeacPages,
} from "@/lib/ds160/ceac-pages";
import { completeDs160Answers } from "../../helpers/complete-ds160";

describe("CEAC page mapping", () => {
  it("keeps official CEAC page order and maps uppercase English values", () => {
    const pages = buildCeacPages(
      completeDs160Answers({
        surnames: "Muñoz",
        givenNames: "José María",
        nationality: "COL",
      }),
    );

    expect(pages.map((page) => page.id)).toEqual([...CEAC_PAGE_IDS]);
    expect(pages[0]?.titleEn).toBe("Personal Information 1");
    expect(pages.at(-1)?.id).toBe("sign-submit");

    const surnames = pages[0]?.fields.find((field) => field.id === "surnames");
    expect(surnames?.ceacLabelEn).toBe("Surnames");
    expect(surnames?.valueEn).toBe("MUNOZ");
    expect(surnames?.helperEs.length).toBeGreaterThan(0);
    expect(surnames?.copiedHintEs).toContain("CEAC");

    const nationality = pages[1]?.fields.find((field) => field.id === "nationality");
    expect(nationality?.ceacPageId).toBe("personal-2");
    expect(nationality?.valueEn).toBe("COL");
  });

  it("always declares the preparer question as YES with Vistoly", () => {
    const pages = buildCeacPages(completeDs160Answers());
    const sign = pages.find((page) => page.id === "sign-submit");
    const assisted = sign?.fields.find((field) => field.id === "preparerAssisted");
    const organization = sign?.fields.find((field) => field.id === "preparerOrganization");
    const relationship = sign?.fields.find((field) => field.id === "preparerRelationship");

    expect(assisted?.ceacLabelEn).toBe(PREPARER_ASSISTED_QUESTION);
    expect(assisted?.valueEn).toBe("YES");
    expect(assisted?.helperEs).toMatch(/honest/i);
    expect(organization?.valueEn).toBe(PREPARER_ORGANIZATION);
    expect(relationship?.valueEn).toBe(PREPARER_RELATIONSHIP);
    expect(sign?.fields.some((field) => field.valueEn === "NO" && field.id === "preparerAssisted")).toBe(false);
  });
});
