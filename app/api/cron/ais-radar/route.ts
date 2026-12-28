import { NextResponse } from "next/server";
import { runDueRadarTicks } from "@/lib/ais-radar/engine";
import { maybeRunAisProxyProbe } from "@/lib/ais-radar/proxy-probe";
import { cronAuthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { captureServerException } from "@/lib/observability/sentry";
import { enqueueRadarWorkers } from "@/lib/ais-radar/fanout";

export const runtime = "nodejs";
export const maxDuration = 300;

async function handle(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    await maybeRunAisProxyProbe();
  } catch {
    // Probe failures must not affect normal radar ticks.
  }

  try {
    const admin = createAdminClient();
    const result = await runDueRadarTicks(admin);
    const fanout = await enqueueRadarWorkers(admin);
    return NextResponse.json({
      status: "ok",
      processed: result.processed,
      expired: result.expired,
      dueRemaining: fanout.dueRemaining,
      workersEnqueued: fanout.workersEnqueued,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ status: "skipped", reason: "supabase_unconfigured" });
    }
    await captureServerException(error, { route: "ais-radar" });
    return NextResponse.json({ error: "No se pudo ejecutar el radar" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
