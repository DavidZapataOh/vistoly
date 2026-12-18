import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import {
  decryptVaultBlob,
  decryptVaultCiphertext,
  isTextVaultKind,
} from "@/lib/vault/decrypt-document";
import type { TravelerRecord } from "@/lib/vault/travelers";

type AdminClient = SupabaseClient<Database>;

export type ExportedVaultImage = {
  mimeType: string;
  base64: string;
};

function asTraveler(row: {
  id: string;
  owner_id: string;
  dek_wrapped: string | null;
  dek_provider: "env" | "kms";
  dek_version: number;
  keep_vault: boolean;
  deleted_at: string | null;
}): TravelerRecord {
  return row;
}

function sniffImageMime(bytes: Buffer): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return "application/octet-stream";
}

async function storageObjectBytes(data: Blob | ArrayBuffer | Buffer): Promise<Buffer> {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  return Buffer.from(await data.arrayBuffer());
}

async function exportStoredImage(
  admin: AdminClient,
  traveler: TravelerRecord,
  storagePath: string,
): Promise<ExportedVaultImage | null> {
  if (!traveler.dek_wrapped) return null;
  try {
    const { data, error } = await admin.storage.from("vault").download(storagePath);
    if (error || !data) return null;
    const encrypted = await storageObjectBytes(data as Blob | ArrayBuffer | Buffer);
    const plain = await decryptVaultBlob(traveler, encrypted);
    return {
      mimeType: sniffImageMime(plain),
      base64: plain.toString("base64"),
    };
  } catch {
    return null;
  }
}

export async function exportSubjectData(admin: AdminClient, userId: string) {
  const { data: profile } = await admin
    .from("profiles")
    .select("id, email, phone_enc, created_at")
    .eq("id", userId)
    .maybeSingle();

  const { data: travelers } = await admin
    .from("travelers")
    .select("id, owner_id, country_origin, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at, created_at")
    .eq("owner_id", userId);

  const owned = travelers ?? [];
  const travelerIds = owned.map((row) => row.id);

  const documents = [];
  if (travelerIds.length > 0) {
    const { data: vaultRows } = await admin
      .from("vault_documents")
      .select("id, traveler_id, kind, ciphertext, storage_path, expires_at, created_at")
      .in("traveler_id", travelerIds);

    for (const row of vaultRows ?? []) {
      const traveler = owned.find((item) => item.id === row.traveler_id);
      let plaintext: unknown = null;
      if (traveler && row.ciphertext && isTextVaultKind(row.kind) && traveler.dek_wrapped) {
        try {
          const decoded = await decryptVaultCiphertext(asTraveler(traveler), row.ciphertext);
          plaintext = row.kind === "passport_fields" ? JSON.parse(decoded) : decoded;
        } catch {
          plaintext = null;
        }
      }
      let image: ExportedVaultImage | null = null;
      if (traveler && row.storage_path) {
        image = await exportStoredImage(admin, asTraveler(traveler), row.storage_path);
      }
      documents.push({
        id: row.id,
        travelerId: row.traveler_id,
        kind: row.kind,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
        storagePath: row.storage_path,
        content: plaintext,
        image,
      });
    }
  }

  const applications = [];
  if (travelerIds.length > 0) {
    const { data: apps } = await admin
      .from("applications")
      .select("id, traveler_id, group_id, status, answers_enc, ds160_enc, created_at")
      .in("traveler_id", travelerIds);
    for (const app of apps ?? []) {
      const traveler = owned.find((item) => item.id === app.traveler_id);
      let answers: unknown = null;
      let ds160: unknown = null;
      if (traveler?.dek_wrapped && app.answers_enc) {
        try {
          answers = JSON.parse(await decryptVaultCiphertext(asTraveler(traveler), app.answers_enc));
        } catch {
          answers = null;
        }
      }
      if (traveler?.dek_wrapped && app.ds160_enc) {
        try {
          ds160 = JSON.parse(await decryptVaultCiphertext(asTraveler(traveler), app.ds160_enc));
        } catch {
          ds160 = null;
        }
      }
      applications.push({
        id: app.id,
        travelerId: app.traveler_id,
        groupId: app.group_id,
        status: app.status,
        createdAt: app.created_at,
        answers,
        ds160,
      });
    }
  }

  const { data: consents } = await admin
    .from("consent_logs")
    .select("id, purpose, channel, text_version, granted, created_at, traveler_id")
    .eq("subject_id", userId)
    .order("created_at", { ascending: true });

  await admin.from("event_logs").insert({
    type: "vault.export",
    payload_min: {
      traveler_count: owned.length,
      document_count: documents.length,
      application_count: applications.length,
    } as Json,
  });

  return {
    exportedAt: new Date().toISOString(),
    profile: profile
      ? { id: profile.id, email: profile.email, createdAt: profile.created_at }
      : { id: userId, email: null, createdAt: null },
    travelers: owned.map((row) => ({
      id: row.id,
      countryOrigin: row.country_origin,
      keepVault: row.keep_vault,
      deletedAt: row.deleted_at,
      createdAt: row.created_at,
    })),
    vaultDocuments: documents,
    applications,
    consents: (consents ?? []).map((row) => ({
      id: row.id,
      purpose: row.purpose,
      channel: row.channel,
      textVersion: row.text_version,
      granted: row.granted,
      createdAt: row.created_at,
      travelerId: row.traveler_id,
    })),
  };
}
