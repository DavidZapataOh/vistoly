import { describe, expect, it } from "vitest";
import { quoteFromMembers } from "@/lib/payments/pricing";
import { summarizeYearlyRevenue, UVT_ALERT_80_COP_2026, UVT_THRESHOLD_COP_2026 } from "@/lib/payments/revenue";

describe("AE6 free second attempt and UVT alert", () => {
  it("charges COP 0 service fee and keeps USD 185 separate", () => {
    const quote = quoteFromMembers({
      groupId: "solo",
      members: [{ isSecondAttempt: true }],
    });
    expect(quote.serviceTotalCop).toBe(0);
    expect(quote.secondAttempt).toBe(true);
    expect(quote.consularFeeUsd).toBe(185);
    expect(quote.lines.some((line) => line.key === "tasa_consular" && line.amountUsd === 185)).toBe(true);
    expect(quote.lines.some((line) => line.key === "segundo_intento" && line.amountCop === 0)).toBe(true);
  });

  it("flags the 80 percent UVT threshold at COP 146.647.200 of COP 183.309.000", () => {
    expect(UVT_THRESHOLD_COP_2026).toBe(183_309_000);
    expect(UVT_ALERT_80_COP_2026).toBe(146_647_200);

    const below = summarizeYearlyRevenue({ fiscalYear: 2026, amountsCop: [146_647_199] });
    expect(below.alert80Reached).toBe(false);

    const at = summarizeYearlyRevenue({
      fiscalYear: 2026,
      amountsCop: [100_000_000, 46_647_200],
    });
    expect(at.totalCop).toBe(146_647_200);
    expect(at.alert80Reached).toBe(true);
    expect(at.uvtThresholdCop).toBe(183_309_000);
  });
});
