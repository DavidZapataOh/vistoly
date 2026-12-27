import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { captureServerException } from "@/lib/observability/sentry";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { runFollowUpSequences } from "@/lib/messaging/sequences";
import { runVaultRetention } from "@/lib/vault/retention";
import { runDueRadarTicks } from "@/lib/ais-radar/engine";
import { claimJobs, completeJob } from "@/lib/jobs/queue";
import { fulfillUnfulfilledPaidOrders } from "@/lib/payments/fulfill";

export const runtime = "nodejs";

async function runReconcile(request: Request): Promise<void> {
  const origin = new URL(request.url).origin;
  const response = await fetch(`${origin}/api/cron/reconcile-payments`, {
    headers: { authorization: request.headers.get("authorization") ?? "" },
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok) {
    throw new Error(`reconcile_payments_failed_${response.status}`);
  }
}

async function handle(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const drained = await drainQueuedMessages(admin);
    const fulfilled = await fulfillUnfulfilledPaidOrders(admin);
    const worker = `jobs-${Date.now()}`;
    const jobs = await claimJobs(admin, worker, 20);
    const results: Array<{ id: string; kind: string; status: string }> = [];

    for (const job of jobs) {
      try {
        if (job.kind === "drain_messages" || job.kind === "notify_retry") await drainQueuedMessages(admin);
        else if (job.kind === "vault_retention") await runVaultRetention(admin);
        else if (job.kind === "radar_tick_batch") await runDueRadarTicks(admin);
        else if (job.kind === "sequences") await runFollowUpSequences(admin);
        else if (job.kind === "reconcile_payments") await runReconcile(request);
        else if (job.kind === "fulfill_payment") await fulfillUnfulfilledPaidOrders(admin);
        await completeJob(admin, job.id, { ok: true });
        results.push({ id: job.id, kind: job.kind, status: "succeeded" });
      } catch (error) {
        await captureServerException(error, { route: "jobs", jobId: job.id, kind: job.kind });
        await completeJob(admin, job.id, {
          ok: false,
          error: error instanceof Error ? error.message : "job_failed",
          attempts: job.attempts,
          maxAttempts: job.max_attempts,
        });
        results.push({ id: job.id, kind: job.kind, status: "failed" });
      }
    }

    return NextResponse.json({ status: "ok", drained, fulfilled, jobs: results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ status: "skipped", reason: "supabase_unconfigured" });
    }
    await captureServerException(error, { route: "jobs" });
    return NextResponse.json({ error: "No se pudieron ejecutar los trabajos" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
