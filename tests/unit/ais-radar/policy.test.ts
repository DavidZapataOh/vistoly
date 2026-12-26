import { describe, expect, it } from "vitest";
import {
  checkBudget,
  computeNextCheckAt,
  evaluateEmptyStreak,
  isFleetCircuitBreakerOpen,
  isWithinPollingWindow,
} from "@/lib/ais-radar/policy";

function bogota(isoLocal: string): Date {
  return new Date(`${isoLocal}-05:00`);
}

describe("AIS radar policy", () => {
  it("allows polling only between 05:00 and 23:00 America/Bogota", () => {
    expect(isWithinPollingWindow(bogota("2026-12-14T04:59:00"))).toBe(false);
    expect(isWithinPollingWindow(bogota("2026-12-14T05:00:00"))).toBe(true);
    expect(isWithinPollingWindow(bogota("2026-12-14T22:59:00"))).toBe(true);
    expect(isWithinPollingWindow(bogota("2026-12-14T23:00:00"))).toBe(false);
  });

  it("enforces the 70 checks and 2 logins per 24h budget", () => {
    expect(checkBudget({ checks_last_24h: 69, logins_last_24h: 1 })).toBe(true);
    expect(checkBudget({ checks_last_24h: 70, logins_last_24h: 0 })).toBe(false);
    expect(checkBudget({ checks_last_24h: 10, logins_last_24h: 2 })).toBe(false);
  });

  it("opens a 60-minute cooldown after 3 consecutive empty responses", () => {
    expect(evaluateEmptyStreak(2)).toEqual({ cooldown: false, minutes: 0 });
    expect(evaluateEmptyStreak(3)).toEqual({ cooldown: true, minutes: 60 });
  });

  it("opens the fleet circuit breaker when more than 20% of the fleet is cooling down", () => {
    expect(isFleetCircuitBreakerOpen(0, 3)).toBe(false);
    expect(isFleetCircuitBreakerOpen(8, 2)).toBe(false);
    expect(isFleetCircuitBreakerOpen(7, 2)).toBe(true);
  });

  it("jitters the next check between 12 and 20 minutes and doubles it when the fleet is degraded", () => {
    const now = bogota("2026-12-14T10:00:00");
    const min = computeNextCheckAt(now, false, () => 0);
    const max = computeNextCheckAt(now, false, () => 1);
    expect(min.getTime() - now.getTime()).toBe(12 * 60_000);
    expect(max.getTime() - now.getTime()).toBe(20 * 60_000);
    const degraded = computeNextCheckAt(now, true, () => 0);
    expect(degraded.getTime() - now.getTime()).toBe(24 * 60_000);
  });
});
