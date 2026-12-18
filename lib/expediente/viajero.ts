export function viajeroQuery(travelerId: string | null | undefined): string {
  if (!travelerId || travelerId === "local") return "";
  return `viajero=${encodeURIComponent(travelerId)}`;
}

export function withViajero(path: string, travelerId: string | null | undefined): string {
  const query = viajeroQuery(travelerId);
  if (!query) return path;
  return path.includes("?") ? `${path}&${query}` : `${path}?${query}`;
}

export const CHECKOUT_READY_STATUSES = [
  "ds160_listo",
  "pagado",
  "firmado",
  "entrevista",
  "entrevista_agendada",
  "aprobada",
] as const;

export function isCheckoutReadyStatus(status: string): boolean {
  return (CHECKOUT_READY_STATUSES as readonly string[]).includes(status);
}
