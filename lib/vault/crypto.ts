import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { KeyProvider } from "./keys/provider";

const IV_LENGTH = 12;

export interface VaultCipher {
  ciphertext: string;
  iv: string;
  tag: string;
  dekVersion: number;
}

export function generateDek(): Buffer {
  return randomBytes(32);
}

export function serializeCipher(cipher: VaultCipher): string {
  return JSON.stringify(cipher);
}

export function parseCipher(payload: string): VaultCipher {
  const parsed = JSON.parse(payload) as VaultCipher;
  if (!parsed.ciphertext || !parsed.iv || !parsed.tag || typeof parsed.dekVersion !== "number") {
    throw new Error("El texto cifrado no tiene el formato de la bóveda");
  }
  return parsed;
}

export function encryptWithDek(plaintext: string, dek: Buffer, dekVersion: number): VaultCipher {
  if (dek.length !== 32) {
    throw new Error("La DEK debe tener 32 bytes");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", dek, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    dekVersion,
  };
}

export function decryptWithDek(payload: VaultCipher, dek: Buffer): string {
  const decipher = createDecipheriv("aes-256-gcm", dek, Buffer.from(payload.iv, "base64"));
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}

export async function encryptField(
  plaintext: string,
  provider: KeyProvider,
  dek?: Buffer,
): Promise<{ cipher: VaultCipher; wrappedDek: string; dekProvider: "env" | "kms" }> {
  const ownerDek = dek ?? generateDek();
  const wrapped = await provider.wrapDek(ownerDek);
  const cipher = encryptWithDek(plaintext, ownerDek, wrapped.version);
  return { cipher, wrappedDek: wrapped.wrapped, dekProvider: wrapped.provider };
}

export async function decryptField(
  payload: VaultCipher,
  wrappedDek: string,
  provider: KeyProvider,
): Promise<string> {
  const dek = await provider.unwrapDek(wrappedDek);
  return decryptWithDek(payload, dek);
}

export function tamperCiphertext(payload: VaultCipher): VaultCipher {
  const bytes = Buffer.from(payload.ciphertext, "base64");
  if (bytes.length === 0) {
    throw new Error("No hay bytes para alterar");
  }
  bytes[0] = bytes[0] ^ 0xff;
  return { ...payload, ciphertext: bytes.toString("base64") };
}
