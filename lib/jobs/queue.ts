import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

export type JobKind =
  | "drain_messages"
  | "reconcile_payments"
  | "radar_tick_batch"
  | "vault_retention"
  | "anonymous_cleanup"
  | "notify_retry"
  | "fulfill_payment"
  | "sequences";

export async function enqueueJob(
  admin: AdminClient,
  kind: JobKind,
  payload: Record<string, unknown> = {},
  runAfter = new Date(),
): Promise<string | null> {
  const { data, error } = await admin
    .from("background_jobs")
    .insert({
      kind,
      payload: payload as Json,
      status: "queued",
      run_after: runAfter.toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) return null;
  await maybeDispatchTrigger(kind, payload);
  return data.id;
}

async function maybeDispatchTrigger(kind: JobKind, payload: Record<string, unknown>): Promise<void> {
  const secret = process.env.TRIGGER_SECRET_KEY?.trim();
  const apiUrl = process.env.TRIGGER_API_URL?.trim();
  if (!secret || !apiUrl) return;
  try {
    await fetch(`${apiUrl.replace(/\/$/, "")}/api/v1/tasks/${encodeURIComponent(kind)}/trigger`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ payload }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // Postgres remains the source of truth if Trigger.dev is unreachable.
  }
}

export async function claimJobs(admin: AdminClient, worker: string, limit = 20, leaseSeconds = 300) {
  const { data, error } = await admin.rpc("claim_background_jobs", {
    p_limit: limit,
    p_worker: worker,
    p_lease_seconds: leaseSeconds,
  });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function completeJob(
  admin: AdminClient,
  jobId: string,
  result: { ok: true } | { ok: false; error: string; attempts: number; maxAttempts: number },
): Promise<void> {
  if (result.ok) {
    await admin
      .from("background_jobs")
      .update({
        status: "succeeded",
        locked_until: null,
        locked_by: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);
    return;
  }

  const dead = result.attempts >= result.maxAttempts;
  const backoffMinutes = Math.min(60, 2 ** Math.min(6, result.attempts));
  await admin
    .from("background_jobs")
    .update({
      status: dead ? "dead" : "failed",
      locked_until: null,
      locked_by: null,
      last_error: result.error.slice(0, 500),
      run_after: new Date(Date.now() + backoffMinutes * 60_000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId);
}
