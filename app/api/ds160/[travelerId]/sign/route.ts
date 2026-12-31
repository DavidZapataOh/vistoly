import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { signDs160Application } from "@/lib/ds160/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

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
    const signed = await signDs160Application(admin, session.userId, travelerId);
    if (!signed.ok) {
      return NextResponse.json(
        {
          error: signed.error,
          reason: "reason" in signed ? signed.reason : undefined,
          openRedFlags: "openRedFlags" in signed ? signed.openRedFlags : undefined,
          missingRequired: "missingRequired" in signed ? signed.missingRequired : undefined,
        },
        { status: signed.status },
      );
    }
    return NextResponse.json({ status: signed.status });
  } catch (error) {
    return capturedRouteError(error, "No se pudo marcar como firmado", { route: "ds160/travelerId/sign" });
  }
}
