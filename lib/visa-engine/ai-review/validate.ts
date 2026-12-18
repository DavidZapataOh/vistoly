import type { Axis, FlagSeverity } from "@/lib/db/types";

export interface AiFlagCandidate {
  ruleId?: string;
  severity?: FlagSeverity | string;
  axis?: Axis | string;
  citation?: string | null;
  titleEs?: string;
  detailEs?: string;
  chapter?: string;
}

export interface ValidatedAiFlag {
  ruleId: string;
  source: "ia";
  severity: FlagSeverity;
  axis: Axis;
  citation: string;
  titleEs: string;
  detailEs: string;
  chapter: string;
}

const AXES: readonly Axis[] = ["arraigo", "finanzas", "coherencia", "plan_viaje"];
const SEVERITIES: readonly FlagSeverity[] = ["roja", "ambar"];

function asAxis(value: unknown): Axis {
  return typeof value === "string" && (AXES as readonly string[]).includes(value)
    ? (value as Axis)
    : "coherencia";
}

function asSeverity(value: unknown): FlagSeverity {
  return typeof value === "string" && (SEVERITIES as readonly string[]).includes(value)
    ? (value as FlagSeverity)
    : "ambar";
}

export function citationIsVerbatim(citation: string | null | undefined, corpusText: string): boolean {
  if (typeof citation !== "string") return false;
  const trimmed = citation.trim();
  if (!trimmed) return false;
  return corpusText.includes(trimmed);
}

export function validateAiFlags(flags: unknown, corpusText: string): ValidatedAiFlag[] {
  if (!Array.isArray(flags)) return [];
  const kept: ValidatedAiFlag[] = [];
  for (const raw of flags) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as AiFlagCandidate;
    if (!citationIsVerbatim(candidate.citation, corpusText)) continue;
    kept.push({
      ruleId: typeof candidate.ruleId === "string" && candidate.ruleId.trim() ? candidate.ruleId.trim() : "ai_flag",
      source: "ia",
      severity: asSeverity(candidate.severity),
      axis: asAxis(candidate.axis),
      citation: candidate.citation!.trim(),
      titleEs: typeof candidate.titleEs === "string" && candidate.titleEs.trim() ? candidate.titleEs.trim() : "Punto por revisar",
      detailEs:
        typeof candidate.detailEs === "string" && candidate.detailEs.trim()
          ? candidate.detailEs.trim()
          : "Hay una contradicción que conviene aclarar antes de continuar.",
      chapter: typeof candidate.chapter === "string" && candidate.chapter.trim() ? candidate.chapter.trim() : "plan-viaje",
    });
  }
  return kept;
}

export const THERMOMETER_WORDS = ["Sólido", "Mejorable", "Revisar", "Por aclarar", "Punto sensible"] as const;

export function thermometerWordsUntouched(
  before: unknown,
  after: unknown,
): boolean {
  return JSON.stringify(before ?? null) === JSON.stringify(after ?? null);
}
