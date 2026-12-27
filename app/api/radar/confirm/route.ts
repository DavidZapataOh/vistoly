import { NextResponse } from "next/server";
import { confirmRadarSlot } from "@/lib/ais-radar/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";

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
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo confirmar el cupo" }, { status: 500 });
  }
}
