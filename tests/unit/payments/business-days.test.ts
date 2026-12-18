import { describe, expect, it } from "vitest";
import { isWithinBusinessDays } from "@/lib/payments/business-days";

describe("withdrawal business-day window", () => {
  it("allows withdrawal inside five Colombian business days and blocks afterwards", () => {
    const paidAt = new Date("2026-12-14T15:00:00.000Z"); // Monday in Bogota
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-18T15:00:00.000Z"), 5)).toBe(true);
    expect(isWithinBusinessDays(paidAt, new Date("2026-12-22T15:00:00.000Z"), 5)).toBe(false);
  });
});
