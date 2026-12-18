const BLOCKED_KEYS = [
  "answers",
  "answer",
  "passport",
  "pasaporte",
  "mrz",
  "email",
  "phone",
  "telefono",
  "nombre",
  "name",
  "cedula",
  "document",
  "income",
  "ingresos",
  "dek",
  "ciphertext",
  "ds160",
  "surnames",
  "givennames",
  "given_names",
  "nationalid",
  "apellido",
];

const BLOCKED_VALUE = /pasaporte|passport|mrz|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

export function isBlockedAnalyticsKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return BLOCKED_KEYS.some((blocked) => normalized.includes(blocked));
}

export function scrubAnalyticsProperties(
  properties: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!properties) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (isBlockedAnalyticsKey(key)) continue;
    if (typeof value === "string" && BLOCKED_VALUE.test(value)) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      clean[key] = scrubAnalyticsProperties(value as Record<string, unknown>);
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

export const SESSION_RECORDING_MASK = {
  maskAllInputs: true,
  maskTextSelector: "[data-private], input, textarea",
} as const;
