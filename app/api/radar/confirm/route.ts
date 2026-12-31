import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { confirmRadarSlot } from "@/lib/ais-radar/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export const runtime = "nodejs";

const ACTIONS = new Set(["confirm_slot", "keep_current", "pause_radar"]);

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const action = typeof body.action === "string" ? body.action : "confirm_slot";
    if (!ACTIONS.has(action)) {
      return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const allowed = await consumeRateLimit(admin, `radar-confirm:${session.userId}`, 20, 60);
    if (!allowed) {
      return NextResponse.json({ error: "Demasiados intentos. Espera un minuto." }, { status: 429 });
    }
    const result = await confirmRadarSlot(
      admin,
      session.userId,
      action as "confirm_slot" | "keep_current" | "pause_radar",
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.result);
  } catch (error) {
    return capturedRouteError(error, "No se pudo confirmar el cupo", { route: "radar/confirm" });
  }
}
