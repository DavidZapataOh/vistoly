import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { createKmsKeyProvider, KmsKeyProviderError } from "@/lib/vault/keys/kms-provider";
import { activeProvider, providerFor } from "@/lib/vault/keys";
import type { KmsClientLike } from "@/lib/vault/keys/kms-provider";

const travelerId = "a1111111-1111-1111-1111-111111111111";

function memoryKms(): KmsClientLike & { lastContext: Record<string, string> | null } {
  const store = new Map<string, { dek: Buffer; travelerId: string }>();
  const client: KmsClientLike & { lastContext: Record<string, string> | null } = {
    lastContext: null,
    async send(command) {
      const input = command.input as {
        Plaintext?: Uint8Array;
        CiphertextBlob?: Uint8Array;
        EncryptionContext?: Record<string, string>;
      };
      const context = input.EncryptionContext ?? null;
      client.lastContext = context;
      if (input.Plaintext) {
        const token = randomBytes(16).toString("hex");
        store.set(token, {
          dek: Buffer.from(input.Plaintext as Uint8Array),
          travelerId: context?.traveler_id ?? "",
        });
        return { CiphertextBlob: Buffer.from(token, "utf8") };
      }
      const token = Buffer.from(input.CiphertextBlob as Uint8Array).toString("utf8");
      const found = store.get(token);
      if (!found || found.travelerId !== context?.traveler_id) {
        throw new Error("InvalidCiphertextException");
      }
      return { Plaintext: found.dek };
    },
  };
  return client;
}

describe("KMS key provider", () => {
  const originalKey = process.env.VAULT_MASTER_KEY_ENV;
  const originalKms = process.env.KMS_KEY_ID;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.VAULT_MASTER_KEY_ENV;
    else process.env.VAULT_MASTER_KEY_ENV = originalKey;
    if (originalKms === undefined) delete process.env.KMS_KEY_ID;
    else process.env.KMS_KEY_ID = originalKms;
  });

  it("wraps and unwraps a DEK with traveler_id encryption context", async () => {
    const client = memoryKms();
    const provider = createKmsKeyProvider({ keyId: "alias/vistoly", client });
    const dek = randomBytes(32);
    const wrapped = await provider.wrapDek(dek, { travelerId });
    expect(wrapped.provider).toBe("kms");
    expect(client.lastContext).toEqual({ traveler_id: travelerId });
    const roundTrip = await provider.unwrapDek(wrapped.wrapped, { travelerId });
    expect(roundTrip.equals(dek)).toBe(true);
  });

  it("fails closed when KMS encrypt or decrypt fails", async () => {
    const failing: KmsClientLike = {
      async send() {
        throw new Error("KMS unavailable");
      },
    };
    const provider = createKmsKeyProvider({ keyId: "alias/vistoly", client: failing });
    await expect(provider.wrapDek(randomBytes(32), { travelerId })).rejects.toBeInstanceOf(
      KmsKeyProviderError,
    );
    await expect(provider.unwrapDek("aaaa", { travelerId })).rejects.toBeInstanceOf(KmsKeyProviderError);
  });

  it("fails closed when traveler_id is missing and never returns plaintext", async () => {
    const provider = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    await expect(provider.wrapDek(randomBytes(32))).rejects.toThrow(/traveler_id/);
    await expect(provider.unwrapDek("aaaa")).rejects.toThrow(/traveler_id/);
  });

  it("dispatches reads by the stored provider and writes with the active provider", async () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    expect(providerFor("env").id).toBe("env");
    expect(activeProvider().id).toBe("env");

    process.env.KMS_KEY_ID = "alias/vistoly";
    expect(activeProvider().id).toBe("kms");
    expect(providerFor("env").id).toBe("env");
    expect(providerFor("kms").id).toBe("kms");
  });

  it("times out a slow KMS request and aborts the underlying call", async () => {
    let aborted = false;
    const provider = createKmsKeyProvider({
      keyId: "alias/vistoly",
      timeoutMs: 20,
      client: {
        async send(_command, options) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 200);
            options?.abortSignal?.addEventListener(
              "abort",
              () => {
                aborted = true;
                clearTimeout(timer);
                reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
              },
              { once: true },
            );
          });
          return { CiphertextBlob: Buffer.from("late") };
        },
      },
    });
    await expect(provider.wrapDek(randomBytes(32), { travelerId })).rejects.toThrow(/timed out/);
    expect(aborted).toBe(true);
  });

  it("does not fall back to the env provider when KMS is requested and misconfigured", () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    expect(() => providerFor("kms")).toThrow(/KMS_KEY_ID/);
    expect(createEnvKeyProvider().id).toBe("env");
  });
});
