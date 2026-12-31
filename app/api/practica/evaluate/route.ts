import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { evaluateTravelerPractice } from "@/lib/practice/service";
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

    const questionId = typeof body.questionId === "string" ? body.questionId.trim() : "";
    const answer = typeof body.answer === "string" ? body.answer : "";
    const travelerId = typeof body.travelerId === "string" ? body.travelerId : null;
    if (!questionId) {
      return NextResponse.json({ error: "Falta questionId" }, { status: 400 });
    }
    if (travelerId && !isUuid(travelerId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const result = await evaluateTravelerPractice(admin, session.userId, session.email, {
      travelerId,
      questionId,
      answer,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      verdict: result.verdict,
      reasonEs: result.reasonEs,
      tipEs: result.tipEs,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo evaluar", { route: "practica/evaluate" });
  }
}
