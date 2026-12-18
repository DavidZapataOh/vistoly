import { DURATION_MAX, DURATION_MIN, DEFAULT_DURATION_DAYS } from "./types";

export function clampDurationDays(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_DURATION_DAYS;
  return Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round(numeric)));
}

export function durationRangeId(days: number): "short" | "standard" | "medium" | "long" {
  if (days <= 6) return "short";
  if (days <= 15) return "standard";
  if (days <= 30) return "medium";
  return "long";
}

export function durationContext(days: number): { text: string; warn: boolean } {
  if (days <= 7) return { text: "Viaje breve y muy fácil de respaldar", warn: false };
  if (days <= 15) return { text: "Duración típica de vacaciones laborales", warn: false };
  if (days <= 30) return { text: "Conviene explicar cómo cubres tu trabajo o negocio", warn: true };
  return { text: "Estancia larga: el cónsul preguntará por tu arraigo", warn: true };
}

export function durationLabel(days: number): string {
  return `${days} ${days === 1 ? "día" : "días"}`;
}
