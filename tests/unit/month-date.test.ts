import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { knownDate, MONTH_DATE_FIELDS } from "@/lib/expediente/month-date";
import { entrySummary } from "@/lib/expediente/repeat-screens";
import { datesAgainstBirth, reversedDates, startedRecently } from "@/lib/expediente/work";
import { isAnswerValid } from "@/lib/visa-engine/ds160/validate";
import { ds160FieldById, US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { completeDs160Answers } from "../helpers/complete-ds160";

beforeEach(() => void vi.useFakeTimers({ now: new Date("2027-01-02T15:00:00Z") }));
afterEach(() => void vi.useRealTimers());
const valid = (id: string, value: string) => isAnswerValid(ds160FieldById(id)!, value);
const row = (answers: Record<string, string>, id: string) => flattenCeacFields(buildCeacPages(completeDs160Answers(answers))).find((item) => item.id === id);

describe("a date without its day", () => {
  it("is enough for jobs and studies, and for nothing else", () => {
    for (const field of US_B1B2_DS160_SCHEMA.fields.filter((item) => item.type === "date")) {
      expect([field.id, valid(field.id, "2018-03")]).toEqual([field.id, MONTH_DATE_FIELDS.has(field.id)]);
    }
  });

  it("still has to be real and in the past", () => {
    expect(valid("schoolStart", "2018-13")).toBe(false);
    expect(valid("schoolStart", "2018")).toBe(false);
    expect(valid("schoolEnd", "2027-01")).toBe(true);
    expect(valid("schoolEnd", "2027-02")).toBe(false);
  });

  it("works on the first day of a month too, when the form refuses the date of today", () => {
    vi.setSystemTime(new Date("2027-01-01T15:00:00Z"));
    expect(valid("schoolEnd", "2027-01")).toBe(true);
    expect(valid("schoolEnd", "2027-01-01")).toBe(false);
    expect(row({ attendedSchool: "yes", schoolStart: "2018-03", schoolEnd: "2027-01" }, "schoolEnd")!.valueEn).toBe("31-DEC-2026");
  });

  it("reaches the form with a day, and says that it is not exact", () => {
    const given = { schoolStart: "2018-03", schoolEnd: "2019-11-28", attendedSchool: "yes" };
    expect(row(given, "schoolStart")).toMatchObject({ valueEn: "01-MAR-2018", helperEs: "No recordabas el día, así que este es aproximado." });
    expect(row(given, "schoolEnd")!.valueEn).toBe("28-NOV-2019");
    expect(row(given, "schoolEnd")!.helperEs).not.toContain("aproximado");
  });

  it("does the same in the second job or school of the list", () => {
    const second = { schoolName: "SENA", schoolCourse: "Sistemas", schoolStart: "2013-02-15", schoolEnd: "2013-02", schoolCountry: "COL", schoolStreet: "Calle 1", schoolCity: "Cali", schoolState: "Valle del Cauca" };
    const rows = flattenCeacFields(buildCeacPages(completeDs160Answers({ attendedSchool: "yes", otherSchools: JSON.stringify([second]) })));
    // It ended the same month it started, so never before.
    expect(rows.find((item) => item.id === "schoolEnd~2")).toMatchObject({ valueEn: "15-FEB-2013", helperEs: "No recordabas el día, así que este es aproximado." });
  });

  it("compares well with the other dates", () => {
    expect(reversedDates({ schoolStart: "2020-05-10", schoolEnd: "2020-05" })).toEqual([]);
    expect(reversedDates({ schoolStart: "2020-05", schoolEnd: "2020-05" })).toEqual([]);
    expect(reversedDates({ schoolStart: "2020-05", schoolEnd: "2020-04" })).toEqual(["schoolEnd"]);
    expect(knownDate("schoolEnd", { schoolStart: "2020-05-10", schoolEnd: "2020-06" })).toBe("2020-06-01");
    expect(datesAgainstBirth({ birthDate: "2018-03-20", schoolStart: "2018-03" })).toEqual([]);
    expect(datesAgainstBirth({ birthDate: "2018-03-20", schoolStart: "2018-02" })).toEqual(["schoolStart"]);
    expect(startedRecently({ workStatus: "employed", jobStartDate: "2022-02" })).toBe(true);
    expect(startedRecently({ workStatus: "employed", jobStartDate: "2022-01" })).toBe(false);
  });

  it("is listed with its month", () => {
    expect(entrySummary("otherSchools", { schoolStart: "2018-03", schoolEnd: "2019-11-28" }).dates).toBe("mar 2018 – nov 2019");
  });
});
