import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { decryptWithDek, encryptWithDek, parseCipher, serializeCipher } from "@/lib/vault/crypto";
import {
  createPrimaryTraveler,
  ensureTravelerDek,
  resolveOwnedTraveler,
} from "@/lib/vault/travelers";

type AdminClient = SupabaseClient<Database>;

export async function ownerDek(admin: AdminClient, ownerId: string): Promise<Buffer> {
  let traveler = await resolveOwnedTraveler(admin, ownerId);
  if (!traveler) {
    traveler = await createPrimaryTraveler(admin, ownerId);
  }
  const ensured = await ensureTravelerDek(admin, traveler);
  return ensured.dek;
}

export function encryptRadarSecret(plaintext: string, dek: Buffer, dekVersion = 1): string {
  return serializeCipher(encryptWithDek(plaintext, dek, dekVersion));
}

export function decryptRadarSecret(ciphertext: string | null | undefined, dek: Buffer): string | null {
  if (!ciphertext) return null;
  return decryptWithDek(parseCipher(ciphertext), dek);
}
