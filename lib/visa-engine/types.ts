export type Axis = "arraigo" | "finanzas" | "coherencia" | "plan_viaje";
export type AxisWord = "Sólido" | "Mejorable" | "Revisar";
export type FlagSeverity = "roja" | "ambar";
export type FlagSource = "regla" | "ia";

export type AnswerValue = string | number | boolean | null;
export type Answers = Record<string, AnswerValue>;

export interface ShowIfCondition {
  cardId: string;
  in?: Array<string | number | boolean>;
  eq?: string | number | boolean;
}

export interface Card {
  id: string;
  axis: Axis;
  promptEs: string;
  options?: string[];
  mapsTo?: { ds160?: string };
  showIf?: ShowIfCondition;
}

export interface CoherenceRule {
  id: string;
  severity: FlagSeverity;
  axis: Axis;
  when: string;
  consulQuestionEs: string;
  source: string;
}

export interface VisaSchema {
  visa: "us-b1b2" | string;
  version: string;
  originPacks: string[];
  cards: Card[];
  rules: CoherenceRule[];
}

export interface CoherenceFlag {
  id: string;
  applicationId: string | null;
  ruleId: string | null;
  source: FlagSource;
  severity: FlagSeverity;
  axis: Axis;
  citation: string | null;
  consulQuestionEs: string;
  resolvedAt: string | null;
}

export interface AxisResult {
  word: AxisWord;
  drivers: string[];
}

export interface ThermometerResult {
  axes: Record<Axis, AxisResult>;
  flags: CoherenceFlag[];
}

export const AXIS_WORDS: readonly AxisWord[] = ["Sólido", "Mejorable", "Revisar"];
export const AXES: readonly Axis[] = ["arraigo", "finanzas", "coherencia", "plan_viaje"];
