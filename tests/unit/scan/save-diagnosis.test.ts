import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyDraft, readDraft, writeDraft } from "@/lib/scan/storage";
import { PERSONAL_DATA_TEXT_VERSION } from "@/lib/vault/consent";
import { saveDiagnosisToServer } from "@/lib/scan/save-diagnosis";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saveDiagnosisToServer", () => {
  it("posts personal-data consent and uploads v2 answers before marking the local draft", async () => {
    const storage = memoryStorage();
    writeDraft(storage, {
      ...emptyDraft(),
      answers: { purpose: "tourism", durationDays: 12, ties: ["work", "family"] },
      cardId: "companion",
    });

    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    await expect(saveDiagnosisToServer(storage)).resolves.toBe("saved");

    expect(calls[0]).toEqual({
      url: "/api/consent",
      body: {
        purpose: "datos_personales",
        textVersion: PERSONAL_DATA_TEXT_VERSION,
        granted: true,
        channel: "web",
      },
    });
    expect(calls[1]).toMatchObject({
      url: "/api/scan/answers",
      body: { answers: { purpose: "tourism", durationDays: 12, ties: ["work", "family"] } },
    });
    const saved = readDraft(storage);
    expect(saved.personalConsent).toBe(true);
    expect(saved.sensitiveConsent).toBe(false);
  });

  it("does not mark local consent when the consent request fails", async () => {
    const storage = memoryStorage();
    writeDraft(storage, {
      ...emptyDraft(),
      answers: { purpose: "tourism" },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));

    await expect(saveDiagnosisToServer(storage)).resolves.toBe("consent_failed");
    expect(readDraft(storage).personalConsent).toBeNull();
  });
});
