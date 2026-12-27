import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { fetchAllPages } from "@/lib/db/pagination";
import { PASSPORT_IMAGE_AFTER_INTERVIEW_DAYS } from "@/lib/vault/passport-payload";

type AdminClient = SupabaseClient<Database>;

export type RetentionResult = {
  deleted: number;
  skippedKeepVault: number;
};

function daysAgoIso(days: number, now: Date): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

export async function runVaultRetention(
  admin: AdminClient,
  now: Date = new Date(),
): Promise<RetentionResult> {
  const documents = await fetchAllPages<{
    id: string;
    traveler_id: string;
    kind: string;
    storage_path: string | null;
    expires_at: string | null;
  }>((from, to) =>
    admin.from("vault_documents").select("id, traveler_id, kind, storage_path, expires_at").range(from, to),
  );

  const travelerIds = [...new Set(documents.map((row) => row.traveler_id))];
  const travelers = new Map<string, { keep_vault: boolean }>();
  const interviewByTraveler = new Map<string, string>();
  for (let index = 0; index < travelerIds.length; index += 200) {
    const batch = travelerIds.slice(index, index + 200);
    const { data } = await admin.from("travelers").select("id, keep_vault").in("id", batch);
    for (const row of data ?? []) travelers.set(row.id, { keep_vault: row.keep_vault });
    const { data: apps } = await admin
      .from("applications")
      .select("traveler_id, interview_reported_at")
      .in("traveler_id", batch);
    for (const app of apps ?? []) {
      if (!app.interview_reported_at) continue;
      const current = interviewByTraveler.get(app.traveler_id);
      if (!current || app.interview_reported_at > current) {
        interviewByTraveler.set(app.traveler_id, app.interview_reported_at);
      }
    }
  }

  const imageCutoff = daysAgoIso(PASSPORT_IMAGE_AFTER_INTERVIEW_DAYS, now);
  const toDelete: { id: string; storage_path: string | null }[] = [];
  let skippedKeepVault = 0;

  for (const doc of documents) {
    const traveler = travelers.get(doc.traveler_id);
    const interviewAt = interviewByTraveler.get(doc.traveler_id);
    const imageExpiredAfterInterview =
      doc.kind === "passport_image" && Boolean(interviewAt && interviewAt <= imageCutoff);
    const pastExpiry = Boolean(doc.expires_at && doc.expires_at <= now.toISOString());

    if (imageExpiredAfterInterview) {
      toDelete.push({ id: doc.id, storage_path: doc.storage_path });
      continue;
    }
    if (pastExpiry) {
      if (traveler?.keep_vault) {
        skippedKeepVault += 1;
        continue;
      }
      toDelete.push({ id: doc.id, storage_path: doc.storage_path });
    }
  }

  const paths = toDelete.map((row) => row.storage_path).filter((path): path is string => Boolean(path));
  if (paths.length > 0) {
    await admin.storage.from("vault").remove(paths);
  }
  for (let index = 0; index < toDelete.length; index += 200) {
    const batch = toDelete.slice(index, index + 200).map((row) => row.id);
    await admin.from("vault_documents").delete().in("id", batch);
  }

  await admin.from("event_logs").insert({
    type: "vault.retention",
    payload_min: { deleted: toDelete.length, skipped_keep_vault: skippedKeepVault } as Json,
  });

  return { deleted: toDelete.length, skippedKeepVault };
}
