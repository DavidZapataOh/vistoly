import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { loadGroupState } from "@/lib/expediente/service";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const group = await loadGroupState(admin, session.userId, session.email);
    return NextResponse.json(group);
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el grupo", { route: "grupo" });
  }
}
