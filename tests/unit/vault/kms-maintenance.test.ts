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
    async countTravelers() {
      return 0;
    },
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

  it("rewraps remaining env keys without a synthetic KMS self-check", async () => {
    process.env.KMS_KEY_ID = "alias/vistoly";
    const rewrap = vi.fn(async () => ({
      examined: 3,
      rewrapped: 3,
      skipped: 0,
      failed: 0,
      remaining: false,
    }));

    const result = await runScheduledKmsMaintenance({ store, rewrap });

    expect(result).toEqual({
      kms: { status: "ok" },
      rewrap: { status: "ok", examined: 3, rewrapped: 3, skipped: 0, failed: 0, remaining: false },
    });
    expect(JSON.stringify(result)).not.toMatch(/dek_wrapped|VAULT_MASTER|plaintext|travelerId/i);
    expect(rewrap).toHaveBeenCalledOnce();
  });

  it("does not call KMS when no env-wrapped keys remain", async () => {
    process.env.KMS_KEY_ID = "alias/vistoly";
    const wrapDek = vi.fn();
    const unwrapDek = vi.fn();
    const { rewrapTravelerDeks } = await import("@/lib/vault/rewrap");

    const result = await runScheduledKmsMaintenance({
      store,
      rewrap: (nextStore) =>
        rewrapTravelerDeks(nextStore, {
          targetProvider: { id: "kms", wrapDek, unwrapDek },
          resolveProvider: () => ({ id: "env", wrapDek, unwrapDek }),
        }),
    });

    expect(result.rewrap).toMatchObject({ examined: 0, rewrapped: 0, failed: 0, remaining: false });
    expect(wrapDek).not.toHaveBeenCalled();
    expect(unwrapDek).not.toHaveBeenCalled();
  });
});
