import { describe, expect, it } from "vitest";
import { addBusinessDays, isWithinBusinessDays } from "@/lib/payments/business-days";

describe("withdrawal business-day window", () => {
  it("allows withdrawal inside five Colombian business days and blocks afterwards", () => {
    const paidAt = new Date("2026-12-14T15:00:00.000Z"); // Monday in Bogota
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-18T15:00:00.000Z"), 5)).toBe(true);
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-22T15:00:00.000Z"), 5)).toBe(false);
  });

  it("skips Colombian holidays when counting the five-day retraction window", () => {
    // Monday 2026-12-07. Tuesday 2026-12-08 is Immaculate Conception.
    const paidAt = new Date("2026-12-07T15:00:00.000Z");
    const deadline = addBusinessDays(paidAt, 5);
    // Business days: Wed 9, Thu 10, Fri 11, Mon 14, Tue 15. Window ends at start of Wed 16 Bogota.
    expect(deadline.toISOString()).toBe("2026-12-16T05:00:00.000Z");
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-15T20:00:00.000Z"), 5)).toBe(true);
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-16T05:00:00.000Z"), 5)).toBe(false);
  });

  it("uses the Bogota calendar date when payment lands after 19:00 local time", () => {
    // Friday 2026-12-18 23:30 Bogota = Saturday 04:30 UTC.
    const paidAt = new Date("2026-12-19T04:30:00.000Z");
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-25T15:00:00.000Z"), 5)).toBe(true);
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-29T05:00:00.000Z"), 5)).toBe(false);
  });

  it("rejects inverted or invalid clocks", () => {
    const paidAt = new Date("2026-12-14T15:00:00.000Z");
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-14T14:00:00.000Z"), 5)).toBe(false);
    expect(isWithinBusinessDays(new Date("invalid"), paidAt, 5)).toBe(false);
  });
});
