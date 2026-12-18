import type { VaultDocumentKind } from "@/lib/db/types";
import { decryptBytes } from "@/lib/vault/bytes";
import { decryptWithDek, parseCipher } from "@/lib/vault/crypto";
import { providerFor } from "@/lib/vault/keys";
import type { TravelerRecord } from "@/lib/vault/travelers";

export async function decryptVaultCiphertext(
  traveler: TravelerRecord,
  ciphertext: string,
): Promise<string> {
  if (!traveler.dek_wrapped) {
    throw new Error("Traveler DEK is missing");
  }
  const provider = providerFor(traveler.dek_provider);
  const dek = await provider.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
  return decryptWithDek(parseCipher(ciphertext), dek);
}

export async function decryptVaultBlob(traveler: TravelerRecord, blob: Buffer): Promise<Buffer> {
  if (!traveler.dek_wrapped) {
    throw new Error("Traveler DEK is missing");
  }
  const provider = providerFor(traveler.dek_provider);
  const dek = await provider.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
  return decryptBytes(blob, dek);
}

export function isTextVaultKind(kind: VaultDocumentKind): boolean {
  return kind === "passport_fields" || kind === "mrz" || kind === "ais_credential";
}
