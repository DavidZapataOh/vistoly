import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateDek } from "@/lib/vault/crypto";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { createSupabaseRewrapStore } from "@/lib/vault/rewrap";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";

vi.mock("server-only", () => ({}));

describe("supabase rewrap store", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
  });

  it("counts, lists, and updates env-wrapped traveler keys", async () => {
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: "traveler-1" });
    const memory = createMemoryAdmin({
      travelers: [
        {
          id: "traveler-1",
          owner_id: "user-1",
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          deleted_at: null,
        },
        {
          id: "traveler-2",
          owner_id: "user-1",
          dek_wrapped: null,
          dek_provider: "env",
          dek_version: 1,
          deleted_at: null,
        },
      ],
    });
    const store = createSupabaseRewrapStore(asAdminClient(memory) as never);
    expect(await store.countTravelers()).toBe(1);
    const listed = await store.listTravelers(10, 0);
    expect(listed).toHaveLength(1);
    const updated = await store.updateWrappedDek({
      id: "traveler-1",
      expectedProvider: "env",
      expectedWrapped: wrapped.wrapped,
      dek_wrapped: "rewrapped",
      dek_provider: "kms",
      dek_version: 2,
    });
    expect(updated).toBe(true);
    expect(memory.tables.travelers[0]?.dek_provider).toBe("kms");
  });

  it("throws when the traveler table cannot be read", async () => {
    const memory = createMemoryAdmin({ failOn: [{ table: "travelers", op: "select" }] });
    const store = createSupabaseRewrapStore(asAdminClient(memory) as never);
    await expect(store.countTravelers()).rejects.toThrow("Could not count traveler DEKs for rewrap");
    await expect(store.listTravelers()).rejects.toThrow("Could not list traveler DEKs for rewrap");
  });
});
