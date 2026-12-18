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

export async function cryptoShredAccount(
  admin: AdminClient,
  userId: string,
): Promise<DeleteAccountResult> {
  const { data: travelers } = await admin
    .from("travelers")
    .select("id, dek_wrapped")
    .eq("owner_id", userId);

  const travelerIds = (travelers ?? []).map((row) => row.id);
  const storagePaths: string[] = [];

  if (travelerIds.length > 0) {
    const { data: documents } = await admin
      .from("vault_documents")
      .select("id, storage_path")
      .in("traveler_id", travelerIds);
    for (const doc of documents ?? []) {
      if (doc.storage_path) storagePaths.push(doc.storage_path);
    }
    if (storagePaths.length > 0) {
      await admin.storage.from("vault").remove(storagePaths);
    }
    await admin.from("vault_documents").delete().in("traveler_id", travelerIds);
  }

  const now = new Date().toISOString();
  await admin
    .from("travelers")
    .update({ dek_wrapped: null, deleted_at: now, keep_vault: false })
    .eq("owner_id", userId);

  await admin.from("applications").update({ answers_enc: null, ds160_enc: null }).in(
    "traveler_id",
    travelerIds.length > 0 ? travelerIds : ["00000000-0000-0000-0000-000000000000"],
  );

  // consent_logs.subject_id references profiles ON DELETE RESTRICT, and
  // consent_logs itself is append-only. Deleting the auth user would cascade
  // to profiles and then fail. Scrub PII, disable the auth user, and keep
  // the consent audit chain intact.
  const { error: profileError } = await admin
    .from("profiles")
    .update({ email: null, phone_enc: null })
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
