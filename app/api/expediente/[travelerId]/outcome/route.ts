import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { reportInterviewOutcome } from "@/lib/outcome/service";

export async function POST(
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

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const outcome = body.outcome === "aprobada" || body.outcome === "negada_214b" ? body.outcome : null;
    if (!outcome) {
      return NextResponse.json({ error: "Resultado inválido" }, { status: 400 });
    }
    const interviewDate = typeof body.interviewDate === "string" ? body.interviewDate : undefined;

    const admin = createAdminClient();
    const result = await reportInterviewOutcome(admin, session.userId, travelerId, { outcome, interviewDate });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ status: result.status, travelerId: result.travelerId });
  } catch (error) {
    return capturedRouteError(error, "No se pudo registrar el resultado", { route: "expediente/travelerId/outcome" });
  }
}
