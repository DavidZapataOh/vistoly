import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { startSecondAttempt } from "@/lib/outcome/service";

export async function POST(
  _request: Request,
  context: { params: Promise<{ travelerId: string }> },
) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const { travelerId } = await context.params;
    if (!isUuid(travelerId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const result = await startSecondAttempt(admin, session.userId, travelerId);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      applicationId: result.applicationId,
      status: result.status,
      alreadyStarted: result.alreadyStarted,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo iniciar el segundo intento", { route: "expediente/travelerId/second-attempt" });
  }
}
