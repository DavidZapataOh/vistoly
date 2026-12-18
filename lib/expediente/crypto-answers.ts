import { decryptWithDek, encryptWithDek, parseCipher, serializeCipher } from "@/lib/vault/crypto";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import type { ScanAnswers } from "@/lib/visa-engine/types";

export function encryptJson(value: unknown, dek: Buffer, dekVersion: number): string {
  return serializeCipher(encryptWithDek(JSON.stringify(value), dek, dekVersion));
}

export function decryptJson<T>(ciphertext: string | null | undefined, dek: Buffer): T | null {
  if (!ciphertext) return null;
  try {
    return JSON.parse(decryptWithDek(parseCipher(ciphertext), dek)) as T;
  } catch {
    return null;
  }
}

export function decryptDs160Answers(ciphertext: string | null | undefined, dek: Buffer): Ds160Answers {
  return decryptJson<Ds160Answers>(ciphertext, dek) ?? {};
}

export function decryptScannerAnswers(ciphertext: string | null | undefined, dek: Buffer): ScanAnswers {
  return decryptJson<ScanAnswers>(ciphertext, dek) ?? {};
}
