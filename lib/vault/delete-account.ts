import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

export type DeleteAccountResult = {
  ok: true;
  cryptoShredded: true;
  authDeleted: boolean;
  authDisabled: boolean;
  profileScrubbed: boolean;
};

export class AccountDeletionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountDeletionError";
  }
}

export async function cryptoShredAccount(
  admin: AdminClient,
  userId: string,
): Promise<DeleteAccountResult> {
  const { data: travelers, error: travelersError } = await admin
    .from("travelers")
    .select("id, dek_wrapped")
    .eq("owner_id", userId);
  if (travelersError) {
    throw new AccountDeletionError("traveler_lookup_failed");
  }

  const travelerIds = (travelers ?? []).map((row) => row.id);
  const storagePaths: string[] = [];

  if (travelerIds.length > 0) {
    const { data: documents, error: documentsError } = await admin
      .from("vault_documents")
      .select("id, storage_path")
      .in("traveler_id", travelerIds);
    if (documentsError) {
      throw new AccountDeletionError("document_lookup_failed");
    }
    for (const doc of documents ?? []) {
      if (doc.storage_path) storagePaths.push(doc.storage_path);
    }
    if (storagePaths.length > 0) {
      const { error: storageError } = await admin.storage.from("vault").remove(storagePaths);
      if (storageError) {
        throw new AccountDeletionError("storage_delete_failed");
      }
    }
    const { error: deleteDocumentsError } = await admin
      .from("vault_documents")
      .delete()
      .in("traveler_id", travelerIds);
    if (deleteDocumentsError) {
      throw new AccountDeletionError("document_delete_failed");
    }
  }

  const now = new Date().toISOString();
  const { error: shredError } = await admin
    .from("travelers")
    .update({ dek_wrapped: null, deleted_at: now, keep_vault: false })
    .eq("owner_id", userId);
  if (shredError) {
    throw new AccountDeletionError("crypto_shred_failed");
  }

  if (travelerIds.length > 0) {
    const { error: applicationsError } = await admin
      .from("applications")
      .update({ answers_enc: null, ds160_enc: null })
      .in("traveler_id", travelerIds);
    if (applicationsError) {
      throw new AccountDeletionError("application_scrub_failed");
    }
    const { error: membershipError } = await admin.from("group_members").delete().in("traveler_id", travelerIds);
    if (membershipError) {
      throw new AccountDeletionError("membership_delete_failed");
    }
  }

  const { error: inviteError } = await admin
    .from("group_invites")
    .update({ revoked_at: now, invited_label: null })
    .eq("invited_by", userId)
    .is("revoked_at", null);
  if (inviteError) {
    throw new AccountDeletionError("invite_revoke_failed");
  }

  const { error: radarError } = await admin
    .from("radar_subscriptions")
    .update({
      status: "revoked",
      ais_email_enc: null,
      ais_password_enc: null,
      ais_session_enc: null,
      pending_slot_date: null,
      pending_slot_time: null,
      pending_asc_date: null,
      pending_asc_time: null,
      pending_expires_at: null,
      updated_at: now,
    })
    .eq("owner_id", userId);
  if (radarError) {
    throw new AccountDeletionError("radar_revoke_failed");
  }

  // consent_logs.subject_id references profiles ON DELETE RESTRICT, and
  // consent_logs itself is append-only. Deleting the auth user would cascade
  // to profiles and then fail. Scrub PII, disable the auth user, and keep
  // the consent audit chain intact.
  const { error: profileError } = await admin
    .from("profiles")
    .update({ email: null, phone_enc: null, phone_hash: null })
    .eq("id", userId);

  let authDeleted = false;
  let authDisabled = false;
  try {
    const deleted = await admin.auth.admin.deleteUser(userId);
    authDeleted = !deleted.error;
  } catch {
    authDeleted = false;
  }

  if (!authDeleted) {
    try {
      const disabled = await admin.auth.admin.updateUserById(userId, {
        ban_duration: "876000h",
        email: `deleted-${userId}@invalid.vistoly.local`,
        user_metadata: { deleted: true },
      });
      authDisabled = !disabled.error;
    } catch {
      authDisabled = false;
    }
  }

  await admin.from("event_logs").insert({
    type: "vault.account.deleted",
    payload_min: {
      traveler_count: travelerIds.length,
      documents_removed: storagePaths.length,
      auth_deleted: authDeleted,
      auth_disabled: authDisabled,
    } as Json,
  });

  return {
    ok: true,
    cryptoShredded: true,
    authDeleted,
    authDisabled,
    profileScrubbed: !profileError,
  };
}
