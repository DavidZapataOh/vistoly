import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { decodeBase64Image, encryptBytes } from "@/lib/vault/bytes";
import { encryptWithDek, serializeCipher } from "@/lib/vault/crypto";
import {
  vaultExpiryIso,
  type PassportVaultPayload,
} from "@/lib/vault/passport-payload";
import { hasMinorRepresentationConsent } from "@/lib/vault/sensitive-consent";
import {
  createPrimaryTraveler,
  ensureProfile,
  ensureTravelerDek,
  resolveOwnedTraveler,
  travelerIsMinor,
} from "@/lib/vault/travelers";

type AdminClient = SupabaseClient<Database>;

export type SavePassportResult =
  | { ok: true; travelerId: string; documentIds: string[] }
  | { ok: false; status: number; error: string };

async function upsertVaultDocument(
  admin: AdminClient,
  input: {
    travelerId: string;
    kind: "passport_fields" | "mrz" | "passport_image";
    ciphertext?: string | null;
    storagePath?: string | null;
    expiresAt: string;
  },
): Promise<string> {
  const { data: existing } = await admin
    .from("vault_documents")
    .select("id, storage_path")
    .eq("traveler_id", input.travelerId)
    .eq("kind", input.kind)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) {
    const { error } = await admin
      .from("vault_documents")
      .update({
        ciphertext: input.ciphertext ?? null,
        storage_path: input.storagePath ?? existing.storage_path,
        expires_at: input.expiresAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    if (error) throw new Error("vault_update_failed");
    return existing.id;
  }

  const { data, error } = await admin
    .from("vault_documents")
    .insert({
      traveler_id: input.travelerId,
      kind: input.kind,
      ciphertext: input.ciphertext ?? null,
      storage_path: input.storagePath ?? null,
      expires_at: input.expiresAt,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error("vault_insert_failed");
  return data.id;
}

export async function savePassportToVault(
  admin: AdminClient,
  userId: string,
  email: string | null,
  payload: PassportVaultPayload,
): Promise<SavePassportResult> {
  await ensureProfile(admin, userId, email);

  let traveler = await resolveOwnedTraveler(admin, userId, payload.travelerId);
  if (payload.travelerId && !traveler) {
    return { ok: false, status: 403, error: "No autorizado" };
  }
  if (!traveler) {
    traveler = await createPrimaryTraveler(admin, userId);
  }

  if (await travelerIsMinor(admin, traveler.id)) {
    const guardianOk = await hasMinorRepresentationConsent(admin, userId, traveler.id);
    if (!guardianOk) {
      return {
        ok: false,
        status: 403,
        error: "Para un menor se necesita la autorización de su representante.",
      };
    }
  }

  const { traveler: keyed, dek } = await ensureTravelerDek(admin, traveler);
  const expiresAt = vaultExpiryIso();
  const documentIds: string[] = [];

  const fieldsCipher = serializeCipher(
    encryptWithDek(JSON.stringify(payload.fields), dek, keyed.dek_version),
  );
  documentIds.push(
    await upsertVaultDocument(admin, {
      travelerId: keyed.id,
      kind: "passport_fields",
      ciphertext: fieldsCipher,
      expiresAt,
    }),
  );

  if (payload.mrz) {
    const mrzCipher = serializeCipher(encryptWithDek(payload.mrz, dek, keyed.dek_version));
    documentIds.push(
      await upsertVaultDocument(admin, {
        travelerId: keyed.id,
        kind: "mrz",
        ciphertext: mrzCipher,
        expiresAt,
      }),
    );
  }

  if (payload.keepImage === true && payload.imageBase64) {
    const bytes = decodeBase64Image(payload.imageBase64);
    if (bytes.length === 0 || bytes.length > 6_000_000) {
      return { ok: false, status: 400, error: "La imagen no es válida" };
    }
    const { data: existingImage } = await admin
      .from("vault_documents")
      .select("storage_path")
      .eq("traveler_id", keyed.id)
      .eq("kind", "passport_image")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const previousPath =
      typeof existingImage?.storage_path === "string" ? existingImage.storage_path : null;

    const encrypted = encryptBytes(bytes, dek);
    const storagePath = `traveler/${keyed.id}/passport-${randomUUID()}.bin`;
    const { error: uploadError } = await admin.storage.from("vault").upload(storagePath, encrypted, {
      contentType: "application/octet-stream",
      upsert: false,
    });
    if (uploadError) {
      return { ok: false, status: 500, error: "No se pudo guardar la imagen" };
    }
    documentIds.push(
      await upsertVaultDocument(admin, {
        travelerId: keyed.id,
        kind: "passport_image",
        storagePath,
        expiresAt,
      }),
    );
    if (previousPath && previousPath !== storagePath) {
      const { error: cleanupError } = await admin.storage.from("vault").remove([previousPath]);
      if (cleanupError) {
        console.error("vault_image_replace_cleanup_failed");
      }
    }
  }

  await admin.from("event_logs").insert({
    type: "vault.passport.saved",
    payload_min: {
      traveler_id: keyed.id,
      source: payload.source,
      checks_passed: payload.checksPassed,
      keep_image: payload.keepImage === true,
      kinds: documentIds.length,
    } as Json,
  });

  return { ok: true, travelerId: keyed.id, documentIds };
}
