import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { requireUserId } from "@/lib/vault/session";
import { parseAnswersPayload } from "@/lib/expediente/payload";
import { saveTravelerAnswers } from "@/lib/expediente/service";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

export async function PUT(
  request: Request,
  context: { params: Promise<{ travelerId: string }> },
) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const { travelerId } = await context.params;
    if (!isUuid(travelerId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const parsed = parseAnswersPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const saved = await saveTravelerAnswers(admin, session.userId, travelerId, parsed.answers as Ds160Answers);
    if (!saved.ok) {
      return NextResponse.json({ error: saved.error }, { status: saved.status });
    }
    return NextResponse.json({
      progress: saved.progress,
      flags: saved.flags,
      missing: saved.missing,
      status: saved.status,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo guardar", { route: "expediente/travelerId/answers" });
  }
}
