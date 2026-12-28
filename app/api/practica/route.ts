import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { loadPracticeSession } from "@/lib/practice/service";

export async function GET(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const url = new URL(request.url);
    const travelerId = url.searchParams.get("travelerId");
    if (travelerId && !isUuid(travelerId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const payload = await loadPracticeSession(admin, session.userId, session.email, travelerId);
    if (!payload.ok) {
      return NextResponse.json({ error: payload.error }, { status: payload.status });
    }
    return NextResponse.json(payload);
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer la práctica", { route: "practica" });
  }
}
