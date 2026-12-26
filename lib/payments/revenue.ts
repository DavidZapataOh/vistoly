// Yearly service-fee totals for GLEMO S.A.S. analytics. The 2026 UVT figures
// remain as operational alert thresholds; they are not a natural-person VAT regime.
export const UVT_THRESHOLD_COP_2026 = 183_309_000;
export const UVT_ALERT_80_COP_2026 = 146_647_200;

export type RevenueYearSummary = {
  fiscalYear: number;
  totalCop: number;
  orderCount: number;
  uvtThresholdCop: number;
  pctOfThreshold: number;
  alert80Reached: boolean;
};

export function summarizeYearlyRevenue(input: {
  fiscalYear: number;
  amountsCop: number[];
}): RevenueYearSummary {
  const totalCop = input.amountsCop.reduce((sum, amount) => sum + amount, 0);
  return {
    fiscalYear: input.fiscalYear,
    totalCop,
    orderCount: input.amountsCop.length,
    uvtThresholdCop: UVT_THRESHOLD_COP_2026,
    pctOfThreshold: Number(((totalCop / UVT_THRESHOLD_COP_2026) * 100).toFixed(4)),
    alert80Reached: totalCop >= UVT_ALERT_80_COP_2026,
  };
}
