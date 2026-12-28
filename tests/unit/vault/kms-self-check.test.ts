import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyKmsRoundTrip } from "@/lib/vault/kms-self-check";
import { createKmsKeyProvider, type KmsClientLike } from "@/lib/vault/keys/kms-provider";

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

describe("KMS self-check", () => {
  it("confirms a wrap and unwrap round trip without returning key material", async () => {
    const provider = createKmsKeyProvider({ keyId: "alias/vistoly", client: memoryKms() });
    await expect(verifyKmsRoundTrip(provider)).resolves.toEqual({ ok: true });
  });

  it("fails closed when KMS cannot decrypt", async () => {
    const provider = createKmsKeyProvider({
      keyId: "alias/vistoly",
      client: {
        async send() {
          throw new Error("KMS unavailable");
        },
      },
    });
    await expect(verifyKmsRoundTrip(provider)).resolves.toEqual({ ok: false });
  });
});
