import schemaJson from "./schemas/us-b1b2.co.json";
import type { VisaSchemaV2 } from "./schema-types";
import type { ScanQuestion } from "./types";

export const US_B1B2_CO_SCHEMA = schemaJson as VisaSchemaV2;
export const SCAN_QUESTIONS: readonly ScanQuestion[] = US_B1B2_CO_SCHEMA.questions;
export const SCAN_STEP_COUNT = SCAN_QUESTIONS.length;

export function questionById(id: string): ScanQuestion | undefined {
  return SCAN_QUESTIONS.find((question) => question.id === id);
}

export function questionIndex(id: string | null | undefined): number {
  if (!id) return 0;
  const index = SCAN_QUESTIONS.findIndex((question) => question.id === id);
  return index >= 0 ? index : 0;
}
