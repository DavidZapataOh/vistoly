import { describe, expect, it } from "vitest";
import {
  CEAC_OPTION_EN,
  CEAC_PAGE_IDS,
  PREPARER_ASSISTED_QUESTION,
  PREPARER_ORGANIZATION,
  PREPARER_RELATIONSHIP,
  buildCeacPages,
  ceacValueForField,
} from "@/lib/ds160/ceac-pages";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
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
    expect(nationality?.valueEn).toBe("COLOMBIA");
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

  it("preserves @ in email CEAC values", () => {
    const emailField = US_B1B2_DS160_SCHEMA.fields.find((field) => field.id === "email");
    const contactEmailField = US_B1B2_DS160_SCHEMA.fields.find((field) => field.id === "usContactEmail");
    expect(emailField).toBeTruthy();
    expect(contactEmailField).toBeTruthy();
    expect(ceacValueForField(emailField!, { email: "ana.perez@example.com" })).toBe("ANA.PEREZ@EXAMPLE.COM");
    expect(ceacValueForField(contactEmailField!, { usContactEmail: "host+visa@example.com" })).toBe(
      "HOST+VISA@EXAMPLE.COM",
    );

    const pages = buildCeacPages(
      completeDs160Answers({
        email: "ana.perez@example.com",
        usContactEmail: "host+visa@example.com",
      }),
    );
    const email = pages.flatMap((page) => page.fields).find((field) => field.id === "email");
    const contactEmail = pages.flatMap((page) => page.fields).find((field) => field.id === "usContactEmail");
    expect(email?.valueEn).toBe("ANA.PEREZ@EXAMPLE.COM");
    expect(contactEmail?.valueEn).toBe("HOST+VISA@EXAMPLE.COM");
  });

  it("maps every select option to an explicit CEAC English value", () => {
    const selectFields = US_B1B2_DS160_SCHEMA.fields.filter(
      (field) => field.type === "select" && field.mapsTo.ceacPage !== "none",
    );
    expect(selectFields.length).toBeGreaterThan(0);

    for (const field of selectFields) {
      const mapping = CEAC_OPTION_EN[field.id];
      expect(mapping, `${field.id} is missing a CEAC option map`).toBeTruthy();
      for (const option of field.options ?? []) {
        const mapped = mapping?.[option.value];
        expect(mapped, `${field.id}:${option.value} leaked an internal code`).toBeTruthy();
        expect(mapped).not.toMatch(/_/);
        if (option.value !== option.value.toUpperCase() || option.value.includes("_")) {
          expect(mapped).not.toBe(option.value);
        }
        expect(ceacValueForField(field, { [field.id]: option.value })).toBe(mapped);
      }
    }

    expect(ceacValueForField(selectFields.find((field) => field.id === "payer")!, { payer: "family_co" })).toBe(
      "OTHER PERSON",
    );
    expect(ceacValueForField(selectFields.find((field) => field.id === "payer")!, { payer: "host_us" })).toBe(
      "OTHER PERSON",
    );
    expect(ceacValueForField(selectFields.find((field) => field.id === "tripPurpose")!, { tripPurpose: "family" })).toBe(
      "TEMP. BUSINESS PLEASURE VISITOR (B) - TOURISM/MEDICAL TREATMENT (B2)",
    );
    expect(
      ceacValueForField(selectFields.find((field) => field.id === "tripPurpose")!, { tripPurpose: "shopping_med" }),
    ).toBe("TEMP. BUSINESS PLEASURE VISITOR (B) - TOURISM/MEDICAL TREATMENT (B2)");
  });
});
