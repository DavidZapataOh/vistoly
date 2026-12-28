import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isKmsConfigured } from "@/lib/vault/keys";
import {
  createSupabaseRewrapStore,
  logRewrapResult,
  reportRewrapFailure,
  rewrapTravelerDeks,
} from "@/lib/vault/rewrap";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const received = Buffer.from(header);
  const wanted = Buffer.from(expected);
  if (received.length !== wanted.length) return false;
  return timingSafeEqual(received, wanted);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  if (!isKmsConfigured()) {
    return NextResponse.json({ status: "skipped", reason: "kms_not_configured" });
  }

  try {
    const admin = createAdminClient();
    const result = await rewrapTravelerDeks(createSupabaseRewrapStore(admin), { route: "rewrap-deks" });
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ status: "skipped", reason: "supabase_unconfigured" });
    }
    logRewrapResult({ status: "failed" });
    await reportRewrapFailure("cron", { route: "rewrap-deks" });
    return NextResponse.json({ error: "No se pudieron reenvolver las llaves" }, { status: 500 });
  }
}
