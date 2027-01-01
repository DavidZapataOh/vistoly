import { describe, expect, it } from "vitest";
import { DS160_CHAPTER_IDS } from "@/lib/visa-engine/ds160/types";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";

describe("DS-160 schema integrity", () => {
  it("declares the ten Colombian B1/B2 chapters in order", () => {
    expect(US_B1B2_DS160_SCHEMA.visa).toBe("us-b1b2");
    expect(US_B1B2_DS160_SCHEMA.origin).toBe("CO");
    expect(US_B1B2_DS160_SCHEMA.chapters.map((chapter) => chapter.id)).toEqual([...DS160_CHAPTER_IDS]);
    expect(US_B1B2_DS160_SCHEMA.chapters.map((chapter) => chapter.labelEs)).toEqual([
      "Pasaporte y datos personales",
      "Dirección y contacto",
      "Plan de viaje",
      "Acompañantes",
      "Viajes anteriores a EE. UU.",
      "Contacto en EE. UU.",
      "Familia",
      "Trabajo y estudios",
      "Últimas preguntas",
      "Foto",
    ]);
  });

  it("gives every field the required contract keys", () => {
    const ids = new Set<string>();
    for (const field of US_B1B2_DS160_SCHEMA.fields) {
      expect(field.id).toBeTruthy();
      expect(ids.has(field.id)).toBe(false);
      ids.add(field.id);
      expect(DS160_CHAPTER_IDS).toContain(field.chapter);
      expect(field.labelEs.length).toBeGreaterThan(0);
      // Help is optional, but it must say something specific when present.
      expect(typeof field.helpEs).toBe("string");
      expect(field.helpEs).not.toMatch(/Responde con el dato real/);
      expect(field.consulWhyEs.length).toBeGreaterThan(0);
      expect(field.type).toBeTruthy();
      expect(typeof field.required).toBe("boolean");
      expect(field.mapsTo.ds160.length).toBeGreaterThan(0);
      expect(field.mapsTo.ceacPage.length).toBeGreaterThan(0);
      if (field.showIf) {
        expect(ids.has(field.showIf.field) || US_B1B2_DS160_SCHEMA.fields.some((item) => item.id === field.showIf?.field)).toBe(
          true,
        );
      }
      if (field.prefillFrom) {
        expect(["mrz", "scanner"]).toContain(field.prefillFrom);
      }
    }
    expect(US_B1B2_DS160_SCHEMA.fields.length).toBeGreaterThan(40);
  });

  it("keeps the photo chapter as self-check without a mandatory upload", () => {
    const photoFields = US_B1B2_DS160_SCHEMA.fields.filter((field) => field.chapter === "foto");
    expect(photoFields.length).toBeGreaterThan(0);
    expect(photoFields.filter((field) => field.id !== "photoLater").every((field) => field.type === "checkbox")).toBe(true);
    expect(photoFields.some((field) => /upload|imagen|archivo/i.test(field.id))).toBe(false);
  });
});
