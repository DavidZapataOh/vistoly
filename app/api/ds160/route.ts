import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { loadDs160Copilot } from "@/lib/ds160/service";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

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
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const payload = await loadDs160Copilot(admin, session.userId, session.email, travelerId);
    if ("statusCode" in payload) {
      return NextResponse.json({ error: payload.error }, { status: payload.statusCode });
    }
    return NextResponse.json(payload);
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el copiloto", { route: "ds160" });
  }
}
