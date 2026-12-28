import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { isKmsConfigured } from "@/lib/vault/keys";
import {
  createSupabaseRewrapStore,
  logRewrapResult,
  reportRewrapFailure,
  rewrapTravelerDeks,
  REWRAP_MAINTENANCE_BUDGET_MS,
  type RewrapResult,
  type RewrapStore,
} from "@/lib/vault/rewrap";

type AdminClient = SupabaseClient<Database>;

export type KmsCheckStatus = "ok" | "failed" | "skipped";

export interface KmsMaintenanceResult {
  kms: { status: KmsCheckStatus; reason?: "kms_not_configured" | "deadline" };
  rewrap:
    | (RewrapResult & { status: "ok" | "partial" | "failed" })
    | { status: "skipped"; reason: "kms_not_configured" | "deadline" };
}

function rewrapStatus(result: RewrapResult): "ok" | "partial" | "failed" {
  if (result.failed > 0 && result.rewrapped === 0) return "failed";
  if (result.failed > 0) return "partial";
  return "ok";
}

export async function runScheduledKmsMaintenance(options: {
  admin?: AdminClient;
  store?: RewrapStore;
  deadlineMs?: number;
  rewrap?: (store: RewrapStore) => Promise<RewrapResult>;
}): Promise<KmsMaintenanceResult> {
  if (!isKmsConfigured()) {
    return {
      kms: { status: "skipped", reason: "kms_not_configured" },
      rewrap: { status: "skipped", reason: "kms_not_configured" },
    };
  }

  if (options.deadlineMs !== undefined && Date.now() >= options.deadlineMs) {
    return {
      kms: { status: "skipped", reason: "deadline" },
      rewrap: { status: "skipped", reason: "deadline" },
    };
  }

  const store = options.store ?? (options.admin ? createSupabaseRewrapStore(options.admin) : null);
  if (!store) {
    throw new Error("KMS rewrap requires a traveler store");
  }

  const deadlineMs = Math.min(
    options.deadlineMs ?? Number.POSITIVE_INFINITY,
    Date.now() + REWRAP_MAINTENANCE_BUDGET_MS,
  );

  try {
    const rewrap =
      options.rewrap ??
      ((nextStore: RewrapStore) => rewrapTravelerDeks(nextStore, { deadlineMs, route: "jobs" }));
    const result = await rewrap(store);
    const status = rewrapStatus(result);
    return {
      kms: { status: status === "ok" ? "ok" : "failed" },
      rewrap: { status, ...result },
    };
  } catch {
    logRewrapResult({ status: "failed" });
    await reportRewrapFailure("maintenance", { route: "jobs" });
    return {
      kms: { status: "failed" },
      rewrap: {
        status: "failed",
        examined: 0,
        rewrapped: 0,
        skipped: 0,
        failed: 0,
        remaining: true,
      },
    };
  }
}
