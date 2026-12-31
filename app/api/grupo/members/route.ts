import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { parseAddMemberPayload } from "@/lib/expediente/payload";
import { addGroupMember } from "@/lib/expediente/service";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const parsed = parseAddMemberPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const added = await addGroupMember(admin, session.userId, session.email, parsed.payload);
    if (!added.ok) {
      return NextResponse.json({ error: added.error }, { status: added.status });
    }
    return NextResponse.json({ travelerId: added.travelerId, ...added.group });
  } catch (error) {
    return capturedRouteError(error, "No se pudo agregar a la persona", { route: "grupo/members" });
  }
}
