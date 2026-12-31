import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { captureServerException } from "@/lib/observability/sentry";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { runFollowUpSequences } from "@/lib/messaging/sequences";
import { runVaultRetention } from "@/lib/vault/retention";
import { runAnonymousUserCleanup } from "@/lib/auth/anonymous-cleanup";
import { runDueRadarTicks } from "@/lib/ais-radar/engine";
import { enqueueRadarWorkers } from "@/lib/ais-radar/fanout";
import { claimJobs, completeJob } from "@/lib/jobs/queue";
import { fulfillUnfulfilledPaidOrders } from "@/lib/payments/fulfill";
import { loadtestNow } from "@/lib/loadtest-clock";
import { runScheduledKmsMaintenance } from "@/lib/vault/kms-maintenance";
import { reportRewrapFailure } from "@/lib/vault/rewrap";

export const runtime = "nodejs";
export const maxDuration = 300;

const JOB_CLAIM_LIMIT = 8;
const JOB_LEASE_SECONDS = 300;
const FUNCTION_BUDGET_MS = 270_000;
const RADAR_RESERVE_MS = 90_000;
const DRAIN_RESERVE_MS = 25_000;
const PRIORITY_DRAIN_MS = 20_000;

async function runReconcile(request: Request): Promise<void> {
  const origin = new URL(request.url).origin;
  const response = await fetch(`${origin}/api/cron/reconcile-payments`, {
    headers: { authorization: request.headers.get("authorization") ?? "" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`reconcile_payments_failed_${response.status}`);
  }
}

async function requeueJob(admin: ReturnType<typeof createAdminClient>, jobId: string): Promise<void> {
  await admin
    .from("background_jobs")
    .update({
      status: "queued",
      locked_until: null,
      locked_by: null,
      run_after: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId);
}

async function runClaimedJob(
  admin: ReturnType<typeof createAdminClient>,
  request: Request,
  now: Date,
  job: { id: string; kind: string; attempts: number; max_attempts: number },
  deadlineMs: number,
): Promise<{ id: string; kind: string; status: string; processed?: number }> {
  try {
    let processed: number | undefined;
    if (job.kind === "drain_messages" || job.kind === "notify_retry") {
      await drainQueuedMessages(admin, now, { deadlineMs });
    } else if (job.kind === "vault_retention") await runVaultRetention(admin);
    else if (job.kind === "anonymous_cleanup") await runAnonymousUserCleanup(admin);
    else if (job.kind === "radar_tick_batch") {
      const result = await runDueRadarTicks(admin, { deadlineMs });
      processed = result.processed;
    } else if (job.kind === "sequences") await runFollowUpSequences(admin, now);
    else if (job.kind === "reconcile_payments") await runReconcile(request);
    else if (job.kind === "fulfill_payment") await fulfillUnfulfilledPaidOrders(admin);
    await completeJob(admin, job.id, { ok: true });
    return { id: job.id, kind: job.kind, status: "succeeded", processed };
  } catch (error) {
    await captureServerException(error, { route: "jobs", jobId: job.id, kind: job.kind });
    await completeJob(admin, job.id, {
      ok: false,
      error: error instanceof Error ? error.message : "job_failed",
      attempts: job.attempts,
      maxAttempts: job.max_attempts,
    });
    return { id: job.id, kind: job.kind, status: "failed" };
  }
}

async function handle(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const started = Date.now();
  const deadlineMs = started + FUNCTION_BUDGET_MS;

  try {
    const admin = createAdminClient();
    const now = loadtestNow(request);

    const priorityDrain = await drainQueuedMessages(admin, now, {
      deadlineMs: Math.min(deadlineMs - RADAR_RESERVE_MS, Date.now() + PRIORITY_DRAIN_MS),
      priorityOnly: true,
    });

    const worker = `jobs-${Date.now()}`;
    const jobs = await claimJobs(admin, worker, JOB_CLAIM_LIMIT, JOB_LEASE_SECONDS);
    const radarJobs = jobs.filter((job) => job.kind === "radar_tick_batch");
    const otherJobs = jobs.filter((job) => job.kind !== "radar_tick_batch");
    const results: Array<{ id: string; kind: string; status: string; processed?: number }> = [];

    const radarDeadline = deadlineMs - DRAIN_RESERVE_MS;
    if (radarJobs.length > 0 && Date.now() < radarDeadline) {
      const radarResults = await Promise.all(
        radarJobs.map((job) => runClaimedJob(admin, request, now, job, radarDeadline)),
      );
      results.push(...radarResults);
    } else {
      for (const job of radarJobs) {
        await requeueJob(admin, job.id);
        results.push({ id: job.id, kind: job.kind, status: "deferred" });
      }
    }

    const drained =
      Date.now() < deadlineMs - 12_000
        ? await drainQueuedMessages(admin, now, {
            deadlineMs: deadlineMs - 12_000,
          })
        : { examined: 0, sent: 0, skipped: 0, deferred: 0, batches: 0, busy: true };

    const fulfilled =
      Date.now() < deadlineMs - 8_000
        ? await fulfillUnfulfilledPaidOrders(admin)
        : { paidOrders: 0, applicationsUpdated: 0, radarOrders: 0, skipped: true };

    for (const job of otherJobs) {
      if (Date.now() > deadlineMs - 8_000) {
        await requeueJob(admin, job.id);
        results.push({ id: job.id, kind: job.kind, status: "deferred" });
        continue;
      }
      results.push(await runClaimedJob(admin, request, now, job, deadlineMs - 4_000));
    }

    let anonymousCleanup: Awaited<ReturnType<typeof runAnonymousUserCleanup>> | { status: "deferred" } = {
      status: "deferred",
    };
    if (Date.now() < deadlineMs - 6_000) {
      try {
        anonymousCleanup = await runAnonymousUserCleanup(admin, now);
      } catch (error) {
        await captureServerException(error, { route: "jobs", job: "anonymous_cleanup" });
        anonymousCleanup = { examined: 0, deleted: 0, skipped: 0 };
      }
    }

    const fanout = await enqueueRadarWorkers(admin);

    let kmsMaintenance: Awaited<ReturnType<typeof runScheduledKmsMaintenance>> | { status: "deferred" } = {
      status: "deferred",
    };
    if (Date.now() < deadlineMs - 4_000) {
      try {
        kmsMaintenance = await runScheduledKmsMaintenance({
          admin,
          deadlineMs: deadlineMs - 2_000,
        });
      } catch {
        await reportRewrapFailure("maintenance", { route: "jobs" });
        kmsMaintenance = {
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

    return NextResponse.json({
      status: "ok",
      elapsedMs: Date.now() - started,
      budgetMs: FUNCTION_BUDGET_MS,
      priorityDrain,
      drained,
      fulfilled,
      jobs: results,
      dueRemaining: fanout.dueRemaining,
      workersEnqueued: fanout.workersEnqueued,
      kms: "kms" in kmsMaintenance ? kmsMaintenance.kms : kmsMaintenance,
      rewrap: "rewrap" in kmsMaintenance ? kmsMaintenance.rewrap : { status: "deferred" },
      anonymousCleanup,
    });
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
