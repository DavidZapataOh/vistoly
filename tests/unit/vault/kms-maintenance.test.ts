import { afterEach, describe, expect, it, vi } from "vitest";
import { runScheduledKmsMaintenance } from "@/lib/vault/kms-maintenance";
import type { RewrapStore } from "@/lib/vault/rewrap";

describe("scheduled KMS maintenance", () => {
  const originalKms = process.env.KMS_KEY_ID;

  afterEach(() => {
    if (originalKms === undefined) delete process.env.KMS_KEY_ID;
    else process.env.KMS_KEY_ID = originalKms;
  });

  const store: RewrapStore = {
    async listTravelers() {
      return [];
    },
    async updateWrappedDek() {
      return true;
    },
  };

  it("skips when KMS is not configured", async () => {
    delete process.env.KMS_KEY_ID;
    await expect(runScheduledKmsMaintenance({ store })).resolves.toEqual({
      kms: { status: "skipped", reason: "kms_not_configured" },
      rewrap: { status: "skipped", reason: "kms_not_configured" },
    });
  });

  it("reports a successful self-check and bounded rewrap without key material", async () => {
    process.env.KMS_KEY_ID = "alias/vistoly";
    const rewrap = vi.fn(async () => ({ examined: 3, rewrapped: 3, skipped: 0, remaining: false }));

    const result = await runScheduledKmsMaintenance({
      store,
      verify: async () => ({ ok: true }),
      rewrap,
    });

    expect(result).toEqual({
      kms: { status: "ok" },
      rewrap: { status: "ok", examined: 3, rewrapped: 3, skipped: 0, remaining: false },
    });
    expect(JSON.stringify(result)).not.toMatch(/dek_wrapped|VAULT_MASTER|plaintext|travelerId/i);
    expect(rewrap).toHaveBeenCalledOnce();
  });

  it("does not rewrap when the KMS self-check fails", async () => {
    process.env.KMS_KEY_ID = "alias/vistoly";
    const rewrap = vi.fn(async () => ({ examined: 1, rewrapped: 1, skipped: 0, remaining: false }));

    await expect(
      runScheduledKmsMaintenance({
        store,
        verify: async () => ({ ok: false }),
        rewrap,
      }),
    ).resolves.toEqual({
      kms: { status: "failed" },
      rewrap: { status: "skipped", reason: "kms_check_failed" },
    });
    expect(rewrap).not.toHaveBeenCalled();
  });
});
