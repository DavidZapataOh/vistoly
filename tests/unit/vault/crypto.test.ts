import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import {
  decryptField,
  decryptWithDek,
  encryptField,
  encryptWithDek,
  generateDek,
  parseCipher,
  serializeCipher,
  type VaultCipher,
} from "@/lib/vault/crypto";

const master = randomBytes(32);

function tamperCiphertext(payload: VaultCipher): VaultCipher {
  const bytes = Buffer.from(payload.ciphertext, "base64");
  if (bytes.length === 0) {
    throw new Error("No hay bytes para alterar");
  }
  bytes[0] = bytes[0] ^ 0xff;
  return { ...payload, ciphertext: bytes.toString("base64") };
}

describe("bóveda AES-256-GCM", () => {
  it("cifrar y descifrar devuelve el mismo valor", async () => {
    const provider = createEnvKeyProvider(master);
    const dek = generateDek();
    const secret = "Ingresos mensuales: rango medio. Pasaporte de prueba AX123456.";
    const encrypted = await encryptField(secret, provider, dek);
    expect(encrypted.dekProvider).toBe("env");
    const roundTrip = await decryptField(encrypted.cipher, encrypted.wrappedDek, provider);
    expect(roundTrip).toBe(secret);
  });

  it("alterar un byte del texto cifrado hace fallar la verificación de integridad", () => {
    const dek = generateDek();
    const cipher = encryptWithDek("respuesta sensible", dek, 1);
    const tampered = tamperCiphertext(cipher);
    expect(() => decryptWithDek(tampered, dek)).toThrow();
  });

  it("el texto cifrado serializado no contiene el texto en claro", async () => {
    const provider = createEnvKeyProvider(master);
    const dek = generateDek();
    const secret = "CEDULA-1020304050-DATO-SENSIBLE";
    const encrypted = await encryptField(secret, provider, dek);
    const serialized = serializeCipher(encrypted.cipher) + encrypted.wrappedDek;
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain("CEDULA");
    expect(serialized).not.toContain("DATO-SENSIBLE");
    expect(encrypted.cipher.ciphertext).not.toBe(secret);
  });

  it("cifrar y descifrar una cadena vacía conserva el valor", async () => {
    const provider = createEnvKeyProvider(master);
    const dek = generateDek();
    const encrypted = await encryptField("", provider, dek);
    expect(encrypted.cipher.ciphertext).toBe("");
    const parsed = parseCipher(serializeCipher(encrypted.cipher));
    const roundTrip = await decryptField(parsed, encrypted.wrappedDek, provider);
    expect(roundTrip).toBe("");
  });
});
