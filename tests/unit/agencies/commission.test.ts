import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENCY_COMMISSION_RATE_BPS,
  commissionCop,
  commissionRateBpsOrDefault,
  defaultTitularCommissionCop,
  formatCommissionPercent,
} from "@/lib/agencies/commission";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("agency commission defaults", () => {
  it("defaults to 20 percent and COP 39.800 on the titular Option A price", () => {
    expect(DEFAULT_AGENCY_COMMISSION_RATE_BPS).toBe(2000);
    expect(commissionRateBpsOrDefault(undefined)).toBe(2000);
    expect(commissionRateBpsOrDefault(1500)).toBe(1500);
    expect(commissionCop(199000, DEFAULT_AGENCY_COMMISSION_RATE_BPS)).toBe(39800);
    expect(defaultTitularCommissionCop()).toBe(39800);
    expect(formatCommissionPercent(2000)).toBe("20 %");
  });

  it("keeps a custom per-agency rate instead of forcing the default", () => {
    expect(commissionCop(199000, 1500)).toBe(29850);
    expect(formatCommissionPercent(1500)).toBe("15 %");
  });

  it("ships an additive migration that sets the 2000 bps default", () => {
    const migration = readFileSync(
      path.join(ROOT, "supabase/migrations/0012_agency_default_commission_20pct.sql"),
      "utf8",
    );
    const previous = readFileSync(
      path.join(ROOT, "supabase/migrations/0011_family_invites_and_agencies.sql"),
      "utf8",
    );
    expect(migration).toContain("alter column commission_rate_bps set default 2000");
    expect(migration).toContain("where commission_rate_bps = 1500");
    expect(previous).toContain("commission_rate_bps integer not null default 1500");
    expect(previous).not.toContain("coalesce(commission_rate_bps, 1500)");
  });
});
