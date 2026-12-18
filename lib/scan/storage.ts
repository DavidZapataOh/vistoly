import type { Answers } from "@/lib/visa-engine/types";

export const SCAN_STORAGE_KEY = "vistoly.scan.v1";

export interface ScanDraft {
  answers: Answers;
  cardId: string | null;
  personalConsent: boolean | null;
  sensitiveConsent: boolean;
  updatedAt: string;
}

export function emptyDraft(): ScanDraft {
  return {
    answers: {},
    cardId: null,
    personalConsent: null,
    sensitiveConsent: false,
    updatedAt: "",
  };
}

export function readDraft(storage: Pick<Storage, "getItem"> | null | undefined): ScanDraft {
  if (!storage) return emptyDraft();
  try {
    const raw = storage.getItem(SCAN_STORAGE_KEY);
    if (!raw) return emptyDraft();
    const parsed = JSON.parse(raw) as Partial<ScanDraft>;
    return {
      answers: parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {},
      cardId: typeof parsed.cardId === "string" ? parsed.cardId : null,
      personalConsent:
        parsed.personalConsent === true ? true : parsed.personalConsent === false ? false : null,
      sensitiveConsent: parsed.sensitiveConsent === true,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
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
  const next = { ...draft, updatedAt: new Date().toISOString() };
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
