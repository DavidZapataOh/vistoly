import { describe, expect, it } from "vitest";
import { emptyDraft, grantPersonalConsent, readDraft, writeDraft } from "@/lib/scan/storage";

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial) data.set("vistoly.scan.v1", initial);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("scan draft storage", () => {
  it("resumes the same v2 question after a reload", () => {
    const storage = memoryStorage();
    writeDraft(storage, {
      ...emptyDraft(),
      answers: { purpose: "tourism", durationDays: 12 },
      cardId: "companion",
    });
    const restored = readDraft(storage);
    expect(restored.cardId).toBe("companion");
    expect(restored.answers.purpose).toBe("tourism");
    expect(restored.answers.durationDays).toBe(12);
  });

  it("sanitizes a stale v1 draft without crashing", () => {
    const storage = memoryStorage(
      JSON.stringify({
        answers: { trip_purpose: "turismo", visa_history: "nunca", trip_days: "15" },
        cardId: "employment",
        personalConsent: null,
        sensitiveConsent: false,
        updatedAt: "2026-12-18T00:00:00.000Z",
      }),
    );
    const restored = readDraft(storage);
    expect(restored.answers).toEqual({});
    expect(restored.cardId).toBeNull();
    expect(restored.personalConsent).toBeNull();
    expect(restored.sensitiveConsent).toBe(false);
  });

  it("keeps answers local when personal consent is missing", () => {
    const draft = emptyDraft();
    expect(draft.personalConsent).toBeNull();
    expect(draft.sensitiveConsent).toBe(false);
  });

  it("accepting personal-data consent never marks sensitive-data consent", () => {
    const next = grantPersonalConsent({
      ...emptyDraft(),
      answers: { purpose: "tourism" },
    });
    expect(next.personalConsent).toBe(true);
    expect(next.sensitiveConsent).toBe(false);
  });
});
