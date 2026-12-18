export type PurposeValue = "tourism" | "family" | "business" | "shopping_med";
export type CompanionValue = "solo" | "partner" | "family" | "group";
export type OccupationValue = "employed" | "freelance" | "business" | "student_other";
export type TenureValue = "lt6m" | "6m_2y" | "2y_5y" | "gt5y";
export type FundingValue = "self" | "family_co" | "employer" | "host_us";
export type TieValue = "work" | "family" | "property" | "studies";
export type TravelHistoryValue = "tier1" | "latam" | "none";
export type VisaHistoryValue = "first" | "renewal" | "refused";

export type QuestionId =
  | "purpose"
  | "durationDays"
  | "companion"
  | "occupation"
  | "tenure"
  | "funding"
  | "ties"
  | "travelHistory"
  | "visaHistory";

export type QuestionType = "cards" | "duration" | "multi";
export type IconName =
  | "compass"
  | "users"
  | "briefcase"
  | "bag"
  | "user"
  | "home"
  | "laptop"
  | "store"
  | "cap"
  | "wallet"
  | "globe"
  | "shield";

export type PillarId = "purpose" | "ties" | "solvency" | "history";
export type PillarStatus = "solid" | "clarify" | "sensitive";
export type PillarWord = "Sólido" | "Por aclarar" | "Punto sensible";

export type AnswerValue = string | number | boolean | string[] | null;
export type Answers = Record<string, AnswerValue>;

export interface ScanAnswers {
  purpose?: PurposeValue;
  durationDays?: number;
  companion?: CompanionValue;
  occupation?: OccupationValue;
  tenure?: TenureValue;
  funding?: FundingValue;
  ties?: TieValue[];
  travelHistory?: TravelHistoryValue;
  visaHistory?: VisaHistoryValue;
}

export interface QuestionOption {
  value: string;
  label: string;
  desc: string;
  icon: IconName;
}

export interface DurationRange {
  id: "short" | "standard" | "medium" | "long";
  label: string;
  sub: string;
  days: number;
}

export interface ScanQuestion {
  id: QuestionId;
  eyebrow: string;
  title: string;
  subtitle: string;
  why: string;
  type: QuestionType;
  options?: QuestionOption[];
  ranges?: DurationRange[];
}

export interface PillarResult {
  id: PillarId;
  name: string;
  status: PillarStatus;
  label: PillarWord;
  text: string;
}

export interface InterviewQuestion {
  question: string;
  why: string;
  tip: string;
}

export interface VerdictResult {
  kicker: string;
  kickerTone: "solid" | "alert";
  title: string;
  summary: string;
  tags: string[];
}

export interface DiagnosticResult {
  complete: boolean;
  verdict: VerdictResult;
  pillars: PillarResult[];
  questions: InterviewQuestion[];
}

export const PILLAR_WORDS: readonly PillarWord[] = ["Sólido", "Por aclarar", "Punto sensible"];
export const PILLAR_IDS: readonly PillarId[] = ["purpose", "ties", "solvency", "history"];
export const QUESTION_IDS: readonly QuestionId[] = [
  "purpose",
  "durationDays",
  "companion",
  "occupation",
  "tenure",
  "funding",
  "ties",
  "travelHistory",
  "visaHistory",
];

export const PURPOSE_VALUES: readonly PurposeValue[] = ["tourism", "family", "business", "shopping_med"];
export const COMPANION_VALUES: readonly CompanionValue[] = ["solo", "partner", "family", "group"];
export const OCCUPATION_VALUES: readonly OccupationValue[] = [
  "employed",
  "freelance",
  "business",
  "student_other",
];
export const TENURE_VALUES: readonly TenureValue[] = ["lt6m", "6m_2y", "2y_5y", "gt5y"];
export const FUNDING_VALUES: readonly FundingValue[] = ["self", "family_co", "employer", "host_us"];
export const TIE_VALUES: readonly TieValue[] = ["work", "family", "property", "studies"];
export const TRAVEL_HISTORY_VALUES: readonly TravelHistoryValue[] = ["tier1", "latam", "none"];
export const VISA_HISTORY_VALUES: readonly VisaHistoryValue[] = ["first", "renewal", "refused"];

export const DURATION_MIN = 3;
export const DURATION_MAX = 90;
export const DEFAULT_DURATION_DAYS = 12;
