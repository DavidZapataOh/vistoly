export const DS160_CHAPTER_IDS = [
  "pasaporte-personal",
  "direccion-contacto",
  "plan-viaje",
  "acompanantes",
  "viajes-anteriores",
  "contacto-eeuu",
  "familia",
  "trabajo-estudios",
  "antecedentes",
  "foto",
] as const;

export type Ds160ChapterId = (typeof DS160_CHAPTER_IDS)[number];

export type Ds160FieldType =
  | "text"
  | "textarea"
  | "repeat"
  | "date"
  | "select"
  | "yesno"
  | "number"
  | "checkbox"
  | "email"
  | "tel";

export type Ds160PrefillSource = "mrz" | "scanner";

export type Ds160AnswerValue = string | number | boolean | null;

export type Ds160Answers = Record<string, Ds160AnswerValue>;

export interface Ds160ShowIf {
  field: string;
  equals?: Ds160AnswerValue;
  notEquals?: Ds160AnswerValue;
  in?: Ds160AnswerValue[];
  notIn?: Ds160AnswerValue[];
}

export interface Ds160Option {
  value: string;
  labelEs: string;
  descEs?: string;
}

export interface Ds160Field {
  id: string;
  chapter: Ds160ChapterId;
  labelEs: string;
  helpEs: string;
  consulWhyEs: string;
  type: Ds160FieldType;
  options?: Ds160Option[];
  required: boolean;
  /** When true, the person may choose No aplica instead of leaving the field blank. */
  doesNotApply?: boolean;
  /** Everyday wording for that choice. Defaults to No aplica. */
  doesNotApplyEs?: string;
  /** Copied to the DS-160 as typed: user names, emails, and native-alphabet names. */
  verbatim?: boolean;
  /** Answer used while the traveler has not given another one. The field gets no question of its own. */
  assumed?: string;
  /** Ask a field that has an assumed answer when any of these answers uses letters outside the Latin alphabet. */
  askIfNonLatin?: string[];
  /** When true, a blank answer is allowed and goes to the DS-160 as Does Not Apply. */
  blankDoesNotApply?: boolean;
  /** When true, the person may choose No lo sé. Maps to DS-160 Do Not Know. */
  doesNotKnow?: boolean;
  showIf?: Ds160ShowIf;
  mapsTo: {
    ds160: string;
    ceacPage: string;
  };
  prefillFrom?: Ds160PrefillSource;
  maxLength?: number;
}

export interface Ds160Chapter {
  id: Ds160ChapterId;
  labelEs: string;
  helpEs: string;
}

export interface Ds160Schema {
  visa: string;
  version: string;
  origin: string;
  destination: string;
  chapters: Ds160Chapter[];
  fields: Ds160Field[];
}

export interface ChapterProgressCount {
  done: number;
  total: number;
}

export interface Ds160Progress {
  chapters_done: number;
  chapters_total: number;
  chapters: Record<string, ChapterProgressCount>;
}

export interface MissingRequiredField {
  id: string;
  chapter: Ds160ChapterId;
  labelEs: string;
}
