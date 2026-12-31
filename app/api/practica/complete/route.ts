import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { completePracticeSession } from "@/lib/practice/service";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const mode = body.mode === "silent" ? "silent" : body.mode === "typed" ? "typed" : null;
    const cardsCompleted = typeof body.cardsCompleted === "number" ? body.cardsCompleted : Number(body.cardsCompleted);
    const travelerId = typeof body.travelerId === "string" ? body.travelerId : null;
    if (!mode || !Number.isInteger(cardsCompleted) || cardsCompleted < 0) {
      return NextResponse.json({ error: "Datos de sesión inválidos" }, { status: 400 });
    }
    if (travelerId && !isUuid(travelerId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const result = await completePracticeSession(admin, session.userId, session.email, {
      travelerId,
      cardsCompleted,
      mode,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ recorded: true, sessionCount: result.sessionCount });
  } catch (error) {
    return capturedRouteError(error, "No se pudo registrar la práctica", { route: "practica/complete" });
  }
}
