import { describe, expect, it } from "vitest";
import { ageInBogota, bogotaIsoDate, minorHasTurnedAdult } from "@/lib/expediente/adult-age";

describe("minor turning 18 in America/Bogota", () => {
  it("treats the 18th birthday in Bogota as adult, including a late UTC evening", () => {
    // 2026-12-31 23:30 Bogota is 2027-01-01 04:30 UTC. Age must use the Bogota date.
    const now = new Date("2027-01-01T04:30:00.000Z");
    expect(bogotaIsoDate(now)).toBe("2026-12-31");
    expect(ageInBogota("2008-12-31", now)).toBe(18);
    expect(minorHasTurnedAdult("2008-12-31", now)).toBe(true);
  });

  it("keeps a traveler minor until the Bogota birthday", () => {
    const now = new Date("2026-12-31T04:30:00.000Z"); // 2026-12-30 23:30 Bogota
    expect(bogotaIsoDate(now)).toBe("2026-12-30");
    expect(minorHasTurnedAdult("2008-12-31", now)).toBe(false);
  });
});
