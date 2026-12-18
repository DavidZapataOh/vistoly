import { describe, expect, it } from "vitest";
import { emptyDraft, grantPersonalConsent, readDraft, writeDraft } from "@/lib/scan/storage";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("scan draft storage", () => {
  it("resumes the same card after a reload", () => {
    const storage = memoryStorage();
    writeDraft(storage, {
      ...emptyDraft(),
      answers: { trip_purpose: "turismo", visa_history: "nunca" },
      cardId: "employment",
    });
    const restored = readDraft(storage);
    expect(restored.cardId).toBe("employment");
    expect(restored.answers.trip_purpose).toBe("turismo");
  });

  it("keeps answers local when personal consent is missing", () => {
    const draft = emptyDraft();
    expect(draft.personalConsent).toBeNull();
    expect(draft.sensitiveConsent).toBe(false);
  });

  it("accepting personal-data consent never marks sensitive-data consent", () => {
    const next = grantPersonalConsent({
      ...emptyDraft(),
      answers: { trip_purpose: "turismo" },
    });
    expect(next.personalConsent).toBe(true);
    expect(next.sensitiveConsent).toBe(false);
  });
});
