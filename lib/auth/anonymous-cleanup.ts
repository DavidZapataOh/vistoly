import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { captureHandledServerError } from "@/lib/observability/route-error";

type AdminClient = SupabaseClient<Database>;

export const ANONYMOUS_CLEANUP_AFTER_DAYS = 30;
export const ANONYMOUS_CLEANUP_BATCH = 50;

export type AnonymousCleanupResult = {
  examined: number;
  deleted: number;
  skipped: number;
};

type QueryResult = { data: unknown; error: { message?: string; name?: string } | null };

function daysAgoIso(days: number, now: Date): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

function errorClass(error: unknown): string {
  if (error && typeof error === "object" && "name" in error && typeof error.name === "string" && error.name) {
    return error.name;
  }
  return "query_error";
}

async function logCleanupError(scope: string, error: unknown): Promise<void> {
  await captureHandledServerError(new Error(errorClass(error)), {
    route: "anonymous-cleanup",
    scope,
  });
}

function rowsPresent(result: QueryResult): "yes" | "no" | "error" {
  if (result.error) return "error";
  return Array.isArray(result.data) && result.data.length > 0 ? "yes" : "no";
}

async function userHasProtectedData(
  admin: AdminClient,
  userId: string,
): Promise<"yes" | "no" | "error"> {
  const results = await Promise.all([
    admin.from("consent_logs").select("id").eq("subject_id", userId).limit(1),
    admin.from("travelers").select("id").eq("owner_id", userId).limit(1),
    admin.from("travel_groups").select("id").eq("owner_id", userId).limit(1),
    admin.from("radar_subscriptions").select("id").eq("owner_id", userId).limit(1),
    admin.from("message_log").select("id").eq("user_id", userId).limit(1),
    admin.from("agency_members").select("user_id").eq("user_id", userId).limit(1),
    admin.from("group_invites").select("id").eq("invited_by", userId).limit(1),
    admin.from("group_invites").select("id").eq("accepted_by", userId).limit(1),
    admin.from("profiles").select("id, email, phone_enc, phone_hash").eq("id", userId).limit(1),
  ]);
  for (const result of results) {
    const state = rowsPresent(result);
    if (state === "error") {
      await logCleanupError("protected_lookup", result.error);
      return "error";
    }
  }

  const profile = Array.isArray(results[8]?.data) ? (results[8].data[0] as Record<string, unknown> | undefined) : undefined;
  if (profile && (profile.email || profile.phone_enc || profile.phone_hash)) return "yes";
  if (results.slice(0, 8).some((result) => rowsPresent(result) === "yes")) return "yes";

  const groups = await admin.from("travel_groups").select("id").eq("owner_id", userId);
  if (groups.error) {
    await logCleanupError("group_lookup", groups.error);
    return "error";
  }
  const groupIds = (groups.data ?? []).map((row) => row.id);
  if (groupIds.length > 0) {
    const [orders, applications] = await Promise.all([
      admin.from("orders").select("id").in("group_id", groupIds).limit(1),
      admin.from("applications").select("id").in("group_id", groupIds).limit(1),
    ]);
    for (const result of [orders, applications]) {
      const state = rowsPresent(result);
      if (state === "error") {
        await logCleanupError("group_relation_lookup", result.error);
        return "error";
      }
      if (state === "yes") return "yes";
    }
    return "yes";
  }

  try {
    const listed = await admin.storage.from("vault").list(`user/${userId}`, { limit: 1 });
    if (listed.error) {
      await logCleanupError("storage_lookup", listed.error);
      return "error";
    }
    if ((listed.data ?? []).length > 0) return "yes";
  } catch (error) {
    await logCleanupError("storage_lookup", error);
    return "error";
  }

  return "no";
}

async function listStaleAnonymousIds(
  admin: AdminClient,
  before: string,
  limit: number,
): Promise<string[] | null> {
  const rpc = await admin.rpc("list_stale_anonymous_user_ids", {
    p_before: before,
    p_limit: limit,
  });
  if (rpc.error || !Array.isArray(rpc.data)) {
    await logCleanupError("list_rpc", rpc.error ?? new Error("rpc_invalid"));
    return null;
  }
  return rpc.data.map((row) => row.id).filter((id): id is string => Boolean(id));
}

export async function runAnonymousUserCleanup(
  admin: AdminClient,
  now: Date = new Date(),
): Promise<AnonymousCleanupResult> {
  const before = daysAgoIso(ANONYMOUS_CLEANUP_AFTER_DAYS, now);
  const ids = await listStaleAnonymousIds(admin, before, ANONYMOUS_CLEANUP_BATCH);
  if (!ids) {
    return { examined: 0, deleted: 0, skipped: 0 };
  }

  let deleted = 0;
  let skipped = 0;

  for (const userId of ids) {
    const protectedState = await userHasProtectedData(admin, userId);
    if (protectedState !== "no") {
      skipped += 1;
      continue;
    }

    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      await logCleanupError("delete_user", error);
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
