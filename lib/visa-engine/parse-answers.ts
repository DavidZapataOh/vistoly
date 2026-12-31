import {
  COMPANION_VALUES,
  DURATION_MAX,
  DURATION_MIN,
  FUNDING_VALUES,
  OCCUPATION_VALUES,
  PURPOSE_VALUES,
  TENURE_VALUES,
  TIE_VALUES,
  TRAVEL_HISTORY_VALUES,
  VISA_HISTORY_VALUES,
  type Answers,
  type CompanionValue,
  type FundingValue,
  type OccupationValue,
  type PurposeValue,
  type ScanAnswers,
  type TenureValue,
  type TieValue,
  type TravelHistoryValue,
  type VisaHistoryValue,
} from "./types";

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function asDurationDays(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= DURATION_MIN && value <= DURATION_MAX) {
    return value;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    const numeric = Number(value);
    if (numeric >= DURATION_MIN && numeric <= DURATION_MAX) return numeric;
  }
  return undefined;
}

function asTies(value: unknown): TieValue[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const unique: TieValue[] = [];
  for (const item of value) {
    if (!isOneOf(item, TIE_VALUES)) return undefined;
    if (!unique.includes(item)) unique.push(item);
  }
  return unique;
}

export function parseScanAnswers(input: unknown): ScanAnswers {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const raw = input as Record<string, unknown>;
  const answers: ScanAnswers = {};

  if (isOneOf(raw.purpose, PURPOSE_VALUES)) answers.purpose = raw.purpose as PurposeValue;
  const durationDays = asDurationDays(raw.durationDays ?? raw.duration);
  if (durationDays !== undefined) answers.durationDays = durationDays;
  if (isOneOf(raw.companion, COMPANION_VALUES)) answers.companion = raw.companion as CompanionValue;
  if (isOneOf(raw.occupation, OCCUPATION_VALUES)) answers.occupation = raw.occupation as OccupationValue;
  if (isOneOf(raw.tenure, TENURE_VALUES)) answers.tenure = raw.tenure as TenureValue;
  if (isOneOf(raw.funding, FUNDING_VALUES)) answers.funding = raw.funding as FundingValue;
  const ties = asTies(raw.ties);
  if (ties) answers.ties = ties;
  if (isOneOf(raw.travelHistory ?? raw.travel_history, TRAVEL_HISTORY_VALUES)) {
    answers.travelHistory = (raw.travelHistory ?? raw.travel_history) as TravelHistoryValue;
  }
  if (isOneOf(raw.visaHistory ?? raw.visa_history, VISA_HISTORY_VALUES)) {
    answers.visaHistory = (raw.visaHistory ?? raw.visa_history) as VisaHistoryValue;
  }

  return answers;
}

export function isScanComplete(answers: ScanAnswers): boolean {
  return Boolean(
    answers.purpose &&
      typeof answers.durationDays === "number" &&
      answers.companion &&
      answers.occupation &&
      answers.tenure &&
      answers.funding &&
      Array.isArray(answers.ties) &&
      answers.travelHistory &&
      answers.visaHistory,
  );
}

export function answersToPayload(answers: ScanAnswers): Answers {
  const payload: Answers = {};
  if (answers.purpose) payload.purpose = answers.purpose;
  if (typeof answers.durationDays === "number") payload.durationDays = answers.durationDays;
  if (answers.companion) payload.companion = answers.companion;
  if (answers.occupation) payload.occupation = answers.occupation;
  if (answers.tenure) payload.tenure = answers.tenure;
  if (answers.funding) payload.funding = answers.funding;
  if (answers.ties) payload.ties = answers.ties;
  if (answers.travelHistory) payload.travelHistory = answers.travelHistory;
  if (answers.visaHistory) payload.visaHistory = answers.visaHistory;
  return payload;
}

export function validateScanPayload(input: unknown): { ok: true; answers: ScanAnswers } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, answers: {} };
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Las respuestas deben ser un objeto" };
  }

  const raw = input as Record<string, unknown>;
  if ("durationDays" in raw && raw.durationDays !== undefined && raw.durationDays !== null) {
    if (asDurationDays(raw.durationDays) === undefined) {
      return { ok: false, error: "durationDays debe ser un número entre 3 y 90" };
    }
  }
  if ("ties" in raw && raw.ties !== undefined && raw.ties !== null) {
    if (!asTies(raw.ties)) {
      return { ok: false, error: "ties debe ser una lista de lazos válidos" };
    }
  }

  const enumChecks: Array<[string, readonly string[]]> = [
    ["purpose", PURPOSE_VALUES],
    ["companion", COMPANION_VALUES],
    ["occupation", OCCUPATION_VALUES],
    ["tenure", TENURE_VALUES],
    ["funding", FUNDING_VALUES],
    ["travelHistory", TRAVEL_HISTORY_VALUES],
    ["visaHistory", VISA_HISTORY_VALUES],
  ];
  for (const [key, allowed] of enumChecks) {
    if (key in raw && raw[key] !== undefined && raw[key] !== null && !isOneOf(raw[key], allowed)) {
      return { ok: false, error: `${key} no es una respuesta válida` };
    }
  }

  return { ok: true, answers: parseScanAnswers(raw) };
}
