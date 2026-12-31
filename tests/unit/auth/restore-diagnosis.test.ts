import { afterEach, describe, expect, it, vi } from "vitest";
import { restoreDiagnosisAfterSignIn } from "@/lib/auth/restore-diagnosis";
import { emptyDraft, readDraft, writeDraft } from "@/lib/scan/storage";
import { PERSONAL_DATA_TEXT_VERSION } from "@/lib/vault/consent";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("restoreDiagnosisAfterSignIn", () => {
  it("does not write personal data when the local draft has no consent", async () => {
    const draftStorage = memoryStorage();
    writeDraft(draftStorage, {
      ...emptyDraft(),
      answers: { purpose: "tourism" },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      restoreDiagnosisAfterSignIn({ draftStorage, flagStorage: memoryStorage() }),
    ).resolves.toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("records consent for the signed-in user before uploading the saved diagnosis", async () => {
    const draftStorage = memoryStorage();
    writeDraft(draftStorage, {
      ...emptyDraft(),
      answers: { purpose: "tourism", durationDays: 12 },
      personalConsent: true,
    });

    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    await expect(
      restoreDiagnosisAfterSignIn({ draftStorage, flagStorage: memoryStorage() }),
    ).resolves.toBe("saved");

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
      body: { answers: { purpose: "tourism", durationDays: 12 } },
    });
    expect(readDraft(draftStorage).personalConsent).toBe(true);
  });
});
