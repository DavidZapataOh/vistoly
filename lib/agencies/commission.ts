export const DEFAULT_AGENCY_COMMISSION_RATE_BPS = 2000;

export const TITULAR_PRICE_COP = 199_000;

export function commissionCop(amountCop: number, rateBps: number): number {
  return Math.round((amountCop * rateBps) / 10000);
}

export function commissionRateBpsOrDefault(rateBps: number | null | undefined): number {
  return typeof rateBps === "number" && Number.isFinite(rateBps)
    ? rateBps
    : DEFAULT_AGENCY_COMMISSION_RATE_BPS;
}

export function formatCommissionPercent(rateBps: number): string {
  const percent = rateBps / 100;
  const label = Number.isInteger(percent) ? String(percent) : percent.toLocaleString("es-CO");
  return `${label} %`;
}

export function defaultTitularCommissionCop(
  rateBps: number = DEFAULT_AGENCY_COMMISSION_RATE_BPS,
): number {
  return commissionCop(TITULAR_PRICE_COP, rateBps);
}
