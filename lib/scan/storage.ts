import { parseScanAnswers } from "@/lib/visa-engine/parse-answers";
import { QUESTION_IDS, type QuestionId, type ScanAnswers } from "@/lib/visa-engine/types";

export const SCAN_STORAGE_KEY = "vistoly.scan.v1";
export const SCAN_DRAFT_VERSION = 2;

export interface ScanDraft {
  version: number;
  answers: ScanAnswers;
  cardId: QuestionId | null;
  personalConsent: boolean | null;
  sensitiveConsent: boolean;
  updatedAt: string;
}

function isQuestionId(value: unknown): value is QuestionId {
  return typeof value === "string" && (QUESTION_IDS as readonly string[]).includes(value);
}

export function emptyDraft(): ScanDraft {
  return {
    version: SCAN_DRAFT_VERSION,
    answers: {},
    cardId: null,
    personalConsent: null,
    sensitiveConsent: false,
    updatedAt: "",
  };
}

export function sanitizeDraft(input: unknown): ScanDraft {
  if (!input || typeof input !== "object" || Array.isArray(input)) return emptyDraft();
  const parsed = input as Partial<ScanDraft> & { answers?: unknown; cardId?: unknown };
  const answers = parseScanAnswers(parsed.answers);
  const cardId = isQuestionId(parsed.cardId) ? parsed.cardId : null;
  return {
    version: SCAN_DRAFT_VERSION,
    answers,
    cardId,
    personalConsent:
      parsed.personalConsent === true ? true : parsed.personalConsent === false ? false : null,
    sensitiveConsent: parsed.sensitiveConsent === true,
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
  };
}

export function readDraft(storage: Pick<Storage, "getItem"> | null | undefined): ScanDraft {
  if (!storage) return emptyDraft();
  try {
    const raw = storage.getItem(SCAN_STORAGE_KEY);
    if (!raw) return emptyDraft();
    return sanitizeDraft(JSON.parse(raw) as unknown);
  } catch {
    return emptyDraft();
  }
}

const listeners = new Set<() => void>();
let cachedSnapshot = JSON.stringify(emptyDraft());
let cachedRaw: string | null = null;

export function subscribeDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function writeDraft(
  storage: Pick<Storage, "setItem"> | null | undefined,
  draft: ScanDraft,
): void {
  if (!storage) return;
  const next = sanitizeDraft({ ...draft, updatedAt: new Date().toISOString() });
  const raw = JSON.stringify(next);
  storage.setItem(SCAN_STORAGE_KEY, raw);
  cachedRaw = raw;
  cachedSnapshot = raw;
  listeners.forEach((listener) => listener());
}

export function draftSnapshot(storage: Pick<Storage, "getItem"> | null | undefined): string {
  if (!storage) return JSON.stringify(emptyDraft());
  const raw = storage.getItem(SCAN_STORAGE_KEY);
  if (raw === cachedRaw) return cachedSnapshot;
  cachedRaw = raw;
  cachedSnapshot = JSON.stringify(readDraft(storage));
  return cachedSnapshot;
}

export function grantPersonalConsent(draft: ScanDraft): ScanDraft {
  return { ...draft, personalConsent: true, sensitiveConsent: false };
}

export function clearDraft(storage: Pick<Storage, "removeItem" | "setItem"> | null | undefined): void {
  if (!storage) return;
  writeDraft(storage, emptyDraft());
}
