import { describe, expect, it } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { hiddenWorkFields, reversedDates, withWorkAnswers } from "@/lib/expediente/work";
import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";
import { isFieldVisible, prefillFromScanner } from "@/lib/visa-engine/mapping";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

const row = (answers: Ds160Answers, id: string) =>
  flattenCeacFields(buildCeacPages(answers)).find((item) => item.id === id)?.valueEn;
const HOME = { homeCountry: "COL", homeStreet: "Calle 1", homeCity: "Cali", homeState: "Valle", primaryPhone: "3001234567" };

describe("work answers", () => {
  it("send an occupation that exists on the DS-160", () => {
    const worker = { workStatus: "employed", occupationArea: "medical", jobTitle: "Enfermera" };
    expect(row(worker, "occupationArea")).toBe("MEDICAL/HEALTH");
    expect(row(worker, "workStatus")).toBeUndefined();
    expect(row(worker, "jobTitle")).toBeUndefined();
    expect(row({ ...worker, occupationArea: "other" }, "jobTitle")).toBe("");
    expect(row({ workStatus: "retired", occupationArea: "medical" }, "workStatus")).toBe("RETIRED");
    expect(row({ workStatus: "retired", occupationArea: "medical" }, "occupationArea")).toBeUndefined();
    expect(row({ workStatus: "student", monthlyIncome: "DOES_NOT_APPLY" }, "monthlyIncome")).toBe("DOES NOT APPLY");
  });

  it("ask for an employer or school only when there is one", () => {
    const employer = ds160FieldById("employerName")!;
    for (const workStatus of ["employed", "freelance", "business", "student"]) {
      expect(isFieldVisible(employer, { workStatus })).toBe(true);
    }
    for (const workStatus of ["retired", "homemaker", "unemployed"]) {
      expect(isFieldVisible(employer, { workStatus })).toBe(false);
    }
  });

  it("take the occupation from the diagnosis unless it joins several cases", () => {
    expect(prefillFromScanner({ occupation: "freelance" }).workStatus).toBe("freelance");
    expect(prefillFromScanner({ occupation: "student_other" }).workStatus).toBeUndefined();
    expect(withWorkAnswers({}, { workStatus: "retired" }).occupation).toBe("student_other");
    expect(withWorkAnswers({}, { workStatus: "business" }).occupation).toBe("business");
  });

  it("copy the home address for someone who works there, and keep it up to date", () => {
    const answers = { ...HOME, workStatus: "freelance" };
    expect(hiddenWorkFields("workplace", { workStatus: "freelance" }).has("workFromHome")).toBe(true);
    const patch = withWorkAnswers(answers, { workFromHome: "yes" });
    expect(patch).toMatchObject({ employerStreet: "Calle 1", employerCity: "Cali", employerPhone: "3001234567" });
    const atHome = { ...answers, ...patch };
    expect(withWorkAnswers(atHome, { homeStreet: "Calle 2" }).employerStreet).toBe("Calle 2");
    expect(withWorkAnswers(atHome, { workFromHome: "no" }).employerStreet).toBe("");
    expect(withWorkAnswers({ ...answers, employerStreet: "Calle 9" }, { workFromHome: "no" }).employerStreet).toBeUndefined();
  });

  it("does not carry a company over as a school", () => {
    const company = { workStatus: "employed", employerName: "ACME" };
    expect(withWorkAnswers(company, { workStatus: "student" }).employerName).toBe("");
    expect(withWorkAnswers(company, { workStatus: "business" }).employerName).toBe("");
  });

  it("write countries and languages in English", () => {
    const trips = { traveledAbroad: "yes", countriesVisited: "ESP, USA" };
    expect([row(trips, "countriesVisited"), row(trips, "countriesVisited~2")]).toEqual(["SPAIN", "UNITED STATES OF AMERICA"]);
    const spoken = { languages: "Español, Inglés, Kogui" };
    expect([row(spoken, "languages"), row(spoken, "languages~2"), row(spoken, "languages~3")]).toEqual(["SPANISH", "ENGLISH", "KOGUI"]);
    expect(row({ homeCountry: "VEN" }, "homeCountry")).toBe("VENEZUELA");
  });

  it("find jobs and studies that end before they start", () => {
    expect(reversedDates({ previousJobStart: "2020-02-01", previousJobEnd: "2020-01-01" })).toEqual(["previousJobEnd"]);
    expect(reversedDates({ schoolStart: "2020-01-01", schoolEnd: "2021-01-01" })).toEqual([]);
  });
});
