import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptWithDek, encryptWithDek, generateDek } from "@/lib/vault/crypto";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { createKmsKeyProvider, type KmsClientLike } from "@/lib/vault/keys/kms-provider";
import {
  rewrapTravelerDeks,
  resetRewrapFailureReports,
  type RewrapStore,
  type TravelerDekRow,
} from "@/lib/vault/rewrap";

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
  const pending = () => rows.filter((row) => row.dek_provider === "env" && row.dek_wrapped);
  return {
    async countTravelers() {
      return pending().length;
    },
    async listTravelers(limit = rows.length, offset = 0) {
      return pending()
        .slice(offset, offset + limit)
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
    resetRewrapFailureReports();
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

    expect(result).toEqual({ examined: 1, rewrapped: 1, skipped: 0, failed: 0, remaining: false });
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

    const result = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: () => env,
      targetProvider: failingKms,
    });

    expect(result).toEqual({ examined: 1, rewrapped: 0, skipped: 0, failed: 1, remaining: true });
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

    expect(result).toEqual({ examined: 2, rewrapped: 2, skipped: 0, failed: 0, remaining: true });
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

    expect(result).toEqual({ examined: 1, rewrapped: 0, skipped: 1, failed: 0, remaining: true });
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

    expect(second).toEqual({ examined: 0, rewrapped: 0, skipped: 0, failed: 0, remaining: false });
    expect(rows[0].dek_provider).toBe("kms");
    expect(process.env.VAULT_MASTER_KEY_ENV).toBe(master.toString("base64"));
  });

  it("continues after a traveler failure and later rotates past a persistently failing row", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const failingId = "f1111111-1111-1111-1111-111111111111";
    const healthyId = "f2222222-2222-2222-2222-222222222222";
    const failingWrapped = await env.wrapDek(generateDek());
    const healthyWrapped = await env.wrapDek(generateDek());
    const rows: TravelerDekRow[] = [
      { id: failingId, dek_wrapped: "not-valid-env-wrap", dek_provider: "env", dek_version: 1 },
      { id: healthyId, dek_wrapped: healthyWrapped.wrapped, dek_provider: "env", dek_version: 1 },
    ];
    const options = {
      resolveProvider: (provider: TravelerDekRow["dek_provider"]) => (provider === "env" ? env : kms),
      targetProvider: kms,
      limit: 1,
    };

    const first = await rewrapTravelerDeks(memoryStore(rows), { ...options, nowMs: 0 });
    expect(first).toEqual({ examined: 1, rewrapped: 0, skipped: 0, failed: 1, remaining: true });
    expect(rows[1].dek_provider).toBe("env");

    const second = await rewrapTravelerDeks(memoryStore(rows), { ...options, nowMs: 60_000 });
    expect(second.rewrapped).toBe(1);
    expect(rows[0].dek_wrapped).toBe("not-valid-env-wrap");
    expect(rows[1].dek_provider).toBe("kms");
    expect(failingWrapped.wrapped).toBeTruthy();
  });

  it("makes no KMS calls when no env-wrapped keys remain", async () => {
    process.env.KMS_KEY_ID = "alias/vistoly";
    const wrapDek = vi.fn();
    const unwrapDek = vi.fn();
    const result = await rewrapTravelerDeks(memoryStore([]), {
      targetProvider: { id: "kms", wrapDek, unwrapDek },
      resolveProvider: () => ({ id: "env", wrapDek, unwrapDek }),
    });
    expect(result).toEqual({ examined: 0, rewrapped: 0, skipped: 0, failed: 0, remaining: false });
    expect(wrapDek).not.toHaveBeenCalled();
    expect(unwrapDek).not.toHaveBeenCalled();
  });

  it("logs only status and counts when a rewrap happens or fails", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const wrapped = await env.wrapDek(generateDek());
    const rows: TravelerDekRow[] = [
      {
        id: "a1111111-1111-1111-1111-111111111111",
        dek_wrapped: wrapped.wrapped,
        dek_provider: "env",
        dek_version: 1,
      },
    ];

    await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: (provider) => (provider === "env" ? env : kms),
      targetProvider: kms,
    });

    expect(info).toHaveBeenCalledOnce();
    const line = String(info.mock.calls[0]?.[0] ?? "");
    expect(JSON.parse(line)).toEqual({
      source: "vistoly-observability",
      kind: "kms_rewrap",
      status: "ok",
      examined: 1,
      rewrapped: 1,
      skipped: 0,
      failed: 0,
      remaining: false,
    });
    expect(line).not.toMatch(/a1111111|dek_wrapped|VAULT_MASTER|PASAPORTE/i);

    info.mockClear();
    await rewrapTravelerDeks(memoryStore([]), {
      targetProvider: kms,
      resolveProvider: () => env,
    });
    expect(info).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();

    info.mockRestore();
    error.mockRestore();
  });

  it("advances the scan past the first 50 failing env rows", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const healthyWrapped = await env.wrapDek(generateDek());
    const rows: TravelerDekRow[] = [];
    for (let index = 0; index < 50; index += 1) {
      rows.push({
        id: `a${String(index).padStart(3, "0")}`,
        dek_wrapped: "not-valid-env-wrap",
        dek_provider: "env",
        dek_version: 1,
      });
    }
    rows.push({
      id: "z-healthy",
      dek_wrapped: healthyWrapped.wrapped,
      dek_provider: "env",
      dek_version: 1,
    });

    const first = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: (provider) => (provider === "env" ? env : kms),
      targetProvider: kms,
      nowMs: 0,
    });
    expect(first.rewrapped).toBe(0);
    expect(rows[50].dek_provider).toBe("env");

    const later = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: (provider) => (provider === "env" ? env : kms),
      targetProvider: kms,
      nowMs: 5 * 60_000,
    });
    expect(later.rewrapped).toBe(1);
    expect(rows[50].dek_provider).toBe("kms");
  });

  it("stops between travelers when the maintenance deadline is reached", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const env = createEnvKeyProvider(master);
    const kms = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    const rows: TravelerDekRow[] = [];
    for (const suffix of ["1", "2"]) {
      const wrapped = await env.wrapDek(generateDek());
      rows.push({
        id: `d1111111-1111-1111-1111-11111111111${suffix}`,
        dek_wrapped: wrapped.wrapped,
        dek_provider: "env",
        dek_version: 1,
      });
    }

    const slowKms = {
      id: "kms" as const,
      async wrapDek(dek: Buffer, context?: { travelerId: string }) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return kms.wrapDek(dek, context);
      },
      unwrapDek: kms.unwrapDek.bind(kms),
    };

    const result = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: (provider) => (provider === "env" ? env : slowKms),
      targetProvider: slowKms,
      deadlineMs: Date.now() + 20,
    });

    expect(result.examined).toBeLessThan(2);
    expect(result.remaining).toBe(true);
    expect(rows.filter((row) => row.dek_provider === "kms").length).toBeLessThan(2);
  });

  it("stops after consecutive KMS outage errors", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";

    const env = createEnvKeyProvider(master);
    const failingKms = createKmsKeyProvider({
      keyId: "alias/vistoly",
      client: {
        async send() {
          throw new Error("KMS unavailable");
        },
      },
    });
    const rows: TravelerDekRow[] = [];
    for (const suffix of ["1", "2", "3"]) {
      const wrapped = await env.wrapDek(generateDek());
      rows.push({
        id: `e1111111-1111-1111-1111-11111111111${suffix}`,
        dek_wrapped: wrapped.wrapped,
        dek_provider: "env",
        dek_version: 1,
      });
    }

    const result = await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: () => env,
      targetProvider: failingKms,
    });

    expect(result.examined).toBe(2);
    expect(result.failed).toBe(2);
    expect(result.remaining).toBe(true);
    expect(rows.every((row) => row.dek_provider === "env")).toBe(true);
  });

  it("reports the first rewrap failure to Sentry and then at most hourly", async () => {
    const master = randomBytes(32);
    process.env.VAULT_MASTER_KEY_ENV = master.toString("base64");
    process.env.KMS_KEY_ID = "alias/vistoly";
    const sentry = await import("@/lib/observability/sentry");
    const capture = vi.spyOn(sentry, "captureServerException").mockResolvedValue(undefined);

    const travelerId = "b1111111-1111-1111-1111-111111111111";
    const env = createEnvKeyProvider(master);
    const wrapped = await env.wrapDek(generateDek());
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

    await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: () => env,
      targetProvider: failingKms,
    });
    await rewrapTravelerDeks(memoryStore(rows), {
      resolveProvider: () => env,
      targetProvider: failingKms,
    });

    expect(capture).toHaveBeenCalledOnce();
    const extra = capture.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(extra.fingerprint).toBe("kms-rewrap-traveler");
    expect(JSON.stringify(extra)).not.toContain(travelerId);
    capture.mockRestore();
  });
});
