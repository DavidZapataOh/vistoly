import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { parseCeacMeta } from "@/lib/ds160/ceac-meta";
import { saveCeacMeta } from "@/lib/ds160/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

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

    const parsed = parseCeacMeta(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const saved = await saveCeacMeta(admin, session.userId, travelerId, parsed.meta);
    if (!saved.ok) {
      return NextResponse.json({ error: saved.error }, { status: saved.status });
    }
    return NextResponse.json({
      applicationIdMasked: saved.applicationIdMasked,
      securityQuestion: saved.securityQuestion,
      securityAnswerMasked: saved.securityAnswerMasked,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo guardar", { route: "ds160/travelerId/ceac-meta" });
  }
}
