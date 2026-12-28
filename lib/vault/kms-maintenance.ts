import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { isKmsConfigured } from "@/lib/vault/keys";
import { verifyKmsRoundTrip } from "@/lib/vault/kms-self-check";
import {
  createSupabaseRewrapStore,
  rewrapTravelerDeks,
  type RewrapResult,
  type RewrapStore,
} from "@/lib/vault/rewrap";

type AdminClient = SupabaseClient<Database>;

export type KmsCheckStatus = "ok" | "failed" | "skipped";

export interface KmsMaintenanceResult {
  kms: { status: KmsCheckStatus; reason?: "kms_not_configured" };
  rewrap:
    | (RewrapResult & { status: "ok" })
    | { status: "skipped"; reason: "kms_not_configured" | "kms_check_failed" | "deadline" };
}

export async function runScheduledKmsMaintenance(options: {
  admin?: AdminClient;
  store?: RewrapStore;
  deadlineMs?: number;
  verify?: () => Promise<{ ok: boolean }>;
  rewrap?: (store: RewrapStore) => Promise<RewrapResult>;
}): Promise<KmsMaintenanceResult> {
  if (!isKmsConfigured()) {
    return {
      kms: { status: "skipped", reason: "kms_not_configured" },
      rewrap: { status: "skipped", reason: "kms_not_configured" },
    };
  }

  const verify = options.verify ?? verifyKmsRoundTrip;
  const check = await verify();
  if (!check.ok) {
    return {
      kms: { status: "failed" },
      rewrap: { status: "skipped", reason: "kms_check_failed" },
    };
  }

  if (options.deadlineMs !== undefined && Date.now() >= options.deadlineMs) {
    return {
      kms: { status: "ok" },
      rewrap: { status: "skipped", reason: "deadline" },
    };
  }

  const store = options.store ?? (options.admin ? createSupabaseRewrapStore(options.admin) : null);
  if (!store) {
    throw new Error("KMS rewrap requires a traveler store");
  }

  const rewrap = options.rewrap ?? ((nextStore: RewrapStore) => rewrapTravelerDeks(nextStore));
  const result = await rewrap(store);
  return {
    kms: { status: "ok" },
    rewrap: { status: "ok", ...result },
  };
}
