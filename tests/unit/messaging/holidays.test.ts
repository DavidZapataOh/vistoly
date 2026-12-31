import { describe, expect, it } from "vitest";
import {
  COLOMBIA_HOLIDAYS_2026_2027,
  colombiaHolidaysForYear,
  isColombiaHoliday,
} from "@/lib/messaging/holidays";

describe("Colombian statutory holidays", () => {
  it("matches the published 2026 and 2027 calendar", () => {
    expect(colombiaHolidaysForYear(2026)).toEqual(
      COLOMBIA_HOLIDAYS_2026_2027.filter((day) => day.startsWith("2026-")),
    );
    expect(colombiaHolidaysForYear(2027)).toEqual(
      COLOMBIA_HOLIDAYS_2026_2027.filter((day) => day.startsWith("2027-")),
    );
  });

  it("recognizes holidays outside the 2026-2027 table", () => {
    expect(isColombiaHoliday("2028-01-01")).toBe(true);
    expect(isColombiaHoliday("2028-01-10")).toBe(true); // Reyes moved to Monday
    expect(isColombiaHoliday("2026-12-08")).toBe(true);
    expect(isColombiaHoliday("2026-12-09")).toBe(false);
  });
});
