import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { decryptWithDek, encryptWithDek, generateDek } from "@/lib/vault/crypto";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { createKmsKeyProvider, type KmsClientLike } from "@/lib/vault/keys/kms-provider";
import { rewrapTravelerDeks, type RewrapStore, type TravelerDekRow } from "@/lib/vault/rewrap";

function memoryKms(): KmsClientLike {
  const store = new Map<string, { dek: Buffer; travelerId: string }>();
  return {
    async send(command) {
      const input = command.input as {
        Plaintext?: Uint8Array;
        CiphertextBlob?: Uint8Array;
        EncryptionContext?: Record<string, string>;
      };
      const context = input.EncryptionContext ?? {};
      if (input.Plaintext) {
        const token = randomBytes(16).toString("hex");
        store.set(token, {
          dek: Buffer.from(input.Plaintext as Uint8Array),
          travelerId: context.traveler_id ?? "",
        });
        return { CiphertextBlob: Buffer.from(token, "utf8") };
      }
      const token = Buffer.from(input.CiphertextBlob as Uint8Array).toString("utf8");
      const found = store.get(token);
      if (!found || found.travelerId !== context.traveler_id) {
        throw new Error("InvalidCiphertextException");
      }
      return { Plaintext: found.dek };
    },
  };
}

function memoryStore(rows: TravelerDekRow[]): RewrapStore {
  return {
    async listTravelers(limit = rows.length) {
      return rows
        .filter((row) => row.dek_provider === "env" && row.dek_wrapped)
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },
    async updateWrappedDek(input) {
      const row = rows.find((item) => item.id === input.id);
      if (!row || row.dek_provider !== input.expectedProvider || row.dek_wrapped !== input.expectedWrapped) {
        return false;
      }
      row.dek_wrapped = input.dek_wrapped;
      row.dek_provider = input.dek_provider;
      row.dek_version = input.dek_version;
      return true;
    },
  };
}

describe("rewrapTravelerDeks", () => {
  const originalKey = process.env.VAULT_MASTER_KEY_ENV;
  const originalKms = process.env.KMS_KEY_ID;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.VAULT_MASTER_KEY_ENV;
    else process.env.VAULT_MASTER_KEY_ENV = originalKey;
    if (originalKms === undefined) delete process.env.KMS_KEY_ID;
    else process.env.KMS_KEY_ID = originalKms;
  });

  it("rewraps env DEKs to mocked KMS and keeps pre-migration ciphertext readable", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const travelerId = "a1111111-1111-1111-1111-111111111111";
    const dek = generateDek();
    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const wrapped = await env.wrapDek(dek);
    const cipher = encryptWithDek("PASAPORTE-AX123456", dek, 1);
    const ciphertextBefore = JSON.stringify(cipher);

    const rows: TravelerDekRow[] = [
      {
        id: travelerId,
        dek_wrapped: wrapped.wrapped,
        dek_provider: "env",
        dek_version: 1,
      },
    ];

    const result = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: (provider) => (provider === "env" ? env : kms),
      targetProvider: kms,
    });

    expect(result).toEqual({ examined: 1, rewrapped: 1, skipped: 0, remaining: false });
    expect(JSON.stringify(cipher)).toBe(ciphertextBefore);
    expect(rows[0].dek_provider).toBe("kms");
    expect(rows[0].dek_version).toBe(2);
    expect(rows[0].dek_wrapped).not.toBe(wrapped.wrapped);

    const dekAfter = await kms.unwrapDek(rows[0].dek_wrapped!, { travelerId });
    expect(decryptWithDek(cipher, dekAfter)).toBe("PASAPORTE-AX123456");
  });

  it("fails closed when KMS wrap fails and leaves the env wrapping untouched", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const travelerId = "b1111111-1111-1111-1111-111111111111";
    const dek = generateDek();
    const env = createEnvKeyProvider(master);
    const wrapped = await env.wrapDek(dek);
    const rows: TravelerDekRow[] = [
      { id: travelerId, dek_wrapped: wrapped.wrapped, dek_provider: "env", dek_version: 1 },
    ];

    const failingKms = createKmsKeyProvider({
      keyId: "alias/vistoly",
      client: {
        async send() {
          throw new Error("KMS unavailable");
        },
      },
    });

    await expect(
      rewrapTravelerDeks(memoryStore(rows), {
        resolveProvider: () => env,
        targetProvider: failingKms,
      }),
    ).rejects.toThrow(/KMS/);

    expect(rows[0].dek_provider).toBe("env");
    expect(rows[0].dek_wrapped).toBe(wrapped.wrapped);
    expect(rows[0].dek_version).toBe(1);
  });

  it("rewraps only a bounded batch and reports remaining env keys", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const rows: TravelerDekRow[] = [];
    for (const suffix of ["1", "2", "3"]) {
      const travelerId = `c1111111-1111-1111-1111-11111111111${suffix}`;
      const wrapped = await env.wrapDek(generateDek());
      rows.push({
        id: travelerId,
        dek_wrapped: wrapped.wrapped,
        dek_provider: "env",
        dek_version: 1,
      });
    }

    const result = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: (provider) => (provider === "env" ? env : kms),
      targetProvider: kms,
      limit: 2,
    });

    expect(result).toEqual({ examined: 2, rewrapped: 2, skipped: 0, remaining: true });
    expect(rows.filter((row) => row.dek_provider === "kms")).toHaveLength(2);
    expect(rows.filter((row) => row.dek_provider === "env")).toHaveLength(1);
  });

  it("skips a traveler when a concurrent update wins the compare-and-swap", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const travelerId = "d1111111-1111-1111-1111-111111111111";
    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const wrapped = await env.wrapDek(generateDek());
    const rows: TravelerDekRow[] = [
      { id: travelerId, dek_wrapped: wrapped.wrapped, dek_provider: "env", dek_version: 1 },
    ];
    const store = memoryStore(rows);
    store.updateWrappedDek = async () => false;

    const result = await rewrapTravelerDeks(store, {
      resolveProvider: (provider) => (provider === "env" ? env : kms),
      targetProvider: kms,
    });

    expect(result).toEqual({ examined: 1, rewrapped: 0, skipped: 1, remaining: false });
    expect(rows[0].dek_provider).toBe("env");
    expect(rows[0].dek_wrapped).toBe(wrapped.wrapped);
  });

  it("is idempotent and keeps VAULT_MASTER_KEY_ENV after a successful rewrap", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const travelerId = "e1111111-1111-1111-1111-111111111111";
    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const wrapped = await env.wrapDek(generateDek());
    const rows: TravelerDekRow[] = [
      { id: travelerId, dek_wrapped: wrapped.wrapped, dek_provider: "env", dek_version: 1 },
    ];
    const store = memoryStore(rows);
    const options = {
      resolveProvider: (provider: TravelerDekRow["dek_provider"]) => (provider === "env" ? env : kms),
      targetProvider: kms,
    };

    await rewrapTravelerDeks(store, options);
    const second = await rewrapTravelerDeks(store, options);

    expect(second).toEqual({ examined: 0, rewrapped: 0, skipped: 0, remaining: false });
    expect(rows[0].dek_provider).toBe("kms");
    expect(process.env.VAULT_MASTER_KEY_ENV).toBe(master.toString("base64"));
  });
});
