import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { requireUserId } from "@/lib/vault/session";
import { reviewTravelerExpediente } from "@/lib/expediente/service";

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
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const reviewed = await reviewTravelerExpediente(admin, session.userId, travelerId);
    if (!reviewed.ok) {
      return NextResponse.json({ error: reviewed.error }, { status: reviewed.status });
    }
    return NextResponse.json({
      status: reviewed.status,
      unlocked: reviewed.unlocked,
      aiStatus: reviewed.aiStatus,
      missing: reviewed.missing,
      flags: reviewed.flags,
      blockers: reviewed.blockers,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo revisar el expediente", { route: "expediente/travelerId/review" });
  }
}
