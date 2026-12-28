import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { runFollowUpSequences } from "@/lib/messaging/sequences";
import { createAdminClient } from "@/lib/supabase/admin";
import { captureServerException } from "@/lib/observability/sentry";
import { loadtestNow } from "@/lib/loadtest-clock";

export const runtime = "nodejs";
export const maxDuration = 300;

async function handle(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const result = await runFollowUpSequences(admin, loadtestNow(request));
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ status: "skipped", reason: "supabase_unconfigured" });
    }
    await captureServerException(error, { route: "sequences" });
    return NextResponse.json({ error: "No se pudieron evaluar las secuencias" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET(request: Request) {
  return handle(request);
}
