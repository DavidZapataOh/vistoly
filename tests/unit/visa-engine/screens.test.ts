import { describe, expect, it } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { DOSSIER_SCREENS, proposedIssueDate, screenForField } from "@/lib/expediente/screens";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

const rows = (answers: Ds160Answers) => flattenCeacFields(buildCeacPages(answers));

describe("dossier screens", () => {
  it("leave no question out of the chapters they cover", () => {
    const everything = {
      surnames: "Мария",
      hasOtherNationality: "yes",
      otherPassport: "yes",
      stayType: "host",
      mailingSame: "no",
      usedOtherPhone: "yes",
      usedOtherEmail: "yes",
      usesSocialMedia: "yes",
      payer: "other",
      payerSameAddress: "no",
      specificPlans: "yes",
      travelingWithOthers: "yes",
      beenToUs: "yes",
      usDriverLicense: "yes",
      hadUsVisa: "yes",
      visaRefused: "yes",
      visaLost: "yes",
      visaCancelled: "yes",
      fatherInUs: "yes",
      motherInUs: "yes",
      spouseSameAddress: "no",
      previouslyEmployed: "yes",
      ...Object.fromEntries(
        US_B1B2_DS160_SCHEMA.fields
          .filter((field) => field.chapter === "antecedentes" && field.type === "yesno")
          .map((field) => [field.id, "yes"]),
      ),
    };
    for (const chapter of new Set(DOSSIER_SCREENS.map((screen) => screen.chapter))) {
      for (const maritalStatus of ["single", "married", "divorced"]) {
        for (const immediateRelativesInUs of ["yes", "no"]) {
          const workStatus = immediateRelativesInUs === "yes" ? "employed" : "unemployed";
          for (const field of clientFieldsForChapter(chapter, { ...everything, maritalStatus, immediateRelativesInUs, workStatus })) {
            expect(screenForField(field.id)?.chapter, field.id).toBe(chapter);
          }
        }
      }
    }
    const known = new Set(US_B1B2_DS160_SCHEMA.fields.map((field) => field.id));
    for (const id of DOSSIER_SCREENS.flatMap((screen) => screen.fields)) expect(known.has(id), id).toBe(true);
  });

  it("propose an issue date only for Colombian passports without one", () => {
    const colombian = { nationality: "COL", passportExpiryDate: "2032-08-20" };
    expect(proposedIssueDate(colombian)).toBe("2022-08-20");
    expect(proposedIssueDate({ ...colombian, passportIssueDate: "2022-08-21" })).toBeNull();
    expect(proposedIssueDate({ ...colombian, nationality: "VEN" })).toBeNull();
    expect(proposedIssueDate({ ...colombian, passportExpiryDate: "2099-08-20" })).toBeNull();
  });

  it("copy social media user names as typed and skip the unused networks", () => {
    const used = rows({ usesSocialMedia: "yes", socialInstagram: "ana_gomez" });
    expect(JSON.stringify(used)).toContain("ana_gomez");
    expect(JSON.stringify(used)).not.toContain("FACEBOOK");
    expect(JSON.stringify(rows({ usesSocialMedia: "no" }))).toContain("NONE");
  });
});
