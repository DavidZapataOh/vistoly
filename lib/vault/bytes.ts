import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_LENGTH = 12;

export function encryptBytes(plain: Buffer, dek: Buffer): Buffer {
  if (dek.length !== 32) {
    throw new Error("The DEK must be 32 bytes");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", dek, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

export function decryptBytes(payload: Buffer, dek: Buffer): Buffer {
  if (payload.length < IV_LENGTH + 16 + 1) {
    throw new Error("Encrypted blob is incomplete");
  }
  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(IV_LENGTH, IV_LENGTH + 16);
  const ciphertext = payload.subarray(IV_LENGTH + 16);
  const decipher = createDecipheriv("aes-256-gcm", dek, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function decodeBase64Image(value: string): Buffer {
  const trimmed = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;
  return Buffer.from(trimmed, "base64");
}
