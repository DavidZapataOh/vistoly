import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { KeyProvider, WrappedDek } from "./provider";

const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const DEK_VERSION = 1;

function masterKeyFromEnv(): Buffer {
  const raw = process.env.VAULT_MASTER_KEY_ENV;
  if (!raw) {
    throw new Error("Falta VAULT_MASTER_KEY_ENV");
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("VAULT_MASTER_KEY_ENV debe ser 32 bytes en base64");
  }
  return key;
}

function pack(iv: Buffer, tag: Buffer, ciphertext: Buffer): string {
  return Buffer.concat([iv, tag, ciphertext]).toString("base64");
}

function unpack(payload: string): { iv: Buffer; tag: Buffer; ciphertext: Buffer } {
  const buf = Buffer.from(payload, "base64");
  if (buf.length < IV_LENGTH + TAG_LENGTH + 1) {
    throw new Error("La llave envuelta está incompleta");
  }
  return {
    iv: buf.subarray(0, IV_LENGTH),
    tag: buf.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH),
    ciphertext: buf.subarray(IV_LENGTH + TAG_LENGTH),
  };
}

export function createEnvKeyProvider(masterKey = masterKeyFromEnv()): KeyProvider {
  if (masterKey.length !== 32) {
    throw new Error("La llave maestra de entorno debe tener 32 bytes");
  }

  return {
    id: "env",
    async wrapDek(dek: Buffer): Promise<WrappedDek> {
      if (dek.length !== 32) {
        throw new Error("La DEK debe tener 32 bytes");
      }
      const iv = randomBytes(IV_LENGTH);
      const cipher = createCipheriv("aes-256-gcm", masterKey, iv);
      const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
      const tag = cipher.getAuthTag();
      return { wrapped: pack(iv, tag, ciphertext), provider: "env", version: DEK_VERSION };
    },
    async unwrapDek(wrapped: string): Promise<Buffer> {
      const { iv, tag, ciphertext } = unpack(wrapped);
      const decipher = createDecipheriv("aes-256-gcm", masterKey, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    },
  };
}
