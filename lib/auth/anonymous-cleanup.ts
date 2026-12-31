import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

export const ANONYMOUS_CLEANUP_AFTER_DAYS = 30;
export const ANONYMOUS_CLEANUP_BATCH = 50;

export type AnonymousCleanupResult = {
  examined: number;
  deleted: number;
  skipped: number;
};

function daysAgoIso(days: number, now: Date): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

async function userHasProtectedData(admin: AdminClient, userId: string): Promise<boolean> {
  const [{ data: consent }, { data: travelers }, { data: groups }] = await Promise.all([
    admin.from("consent_logs").select("id").eq("subject_id", userId).limit(1),
    admin.from("travelers").select("id").eq("owner_id", userId).limit(1),
    admin.from("travel_groups").select("id").eq("owner_id", userId).limit(1),
  ]);
  if ((consent ?? []).length > 0) return true;
  if ((travelers ?? []).length > 0) return true;

  const groupIds = (groups ?? []).map((row) => row.id);
  if (groupIds.length === 0) return false;
  const { data: orders } = await admin.from("orders").select("id").in("group_id", groupIds).limit(1);
  return (orders ?? []).length > 0;
}

async function listStaleAnonymousIds(admin: AdminClient, before: string, limit: number): Promise<string[]> {
  const rpc = await admin.rpc("list_stale_anonymous_user_ids", {
    p_before: before,
    p_limit: limit,
  });
  if (!rpc.error && Array.isArray(rpc.data)) {
    return (rpc.data as Array<{ id?: string }>).map((row) => row.id).filter((id): id is string => Boolean(id));
  }

  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listed.error) return [];
  return listed.data.users
    .filter((user) => user.is_anonymous === true && user.created_at < before)
    .slice(0, limit)
    .map((user) => user.id);
}

export async function runAnonymousUserCleanup(
  admin: AdminClient,
  now: Date = new Date(),
): Promise<AnonymousCleanupResult> {
  const before = daysAgoIso(ANONYMOUS_CLEANUP_AFTER_DAYS, now);
  const ids = await listStaleAnonymousIds(admin, before, ANONYMOUS_CLEANUP_BATCH);
  let deleted = 0;
  let skipped = 0;

  for (const userId of ids) {
    if (await userHasProtectedData(admin, userId)) {
      skipped += 1;
      continue;
    }
    await admin.from("profiles").delete().eq("id", userId);
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      skipped += 1;
      continue;
    }
    deleted += 1;
  }

  await admin.from("event_logs").insert({
    type: "anonymous_cleanup",
    payload_min: {
      examined: ids.length,
      deleted,
      skipped,
    } as Json,
  });

  return { examined: ids.length, deleted, skipped };
}
