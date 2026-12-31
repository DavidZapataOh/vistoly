import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { removeGroupMember } from "@/lib/expediente/service";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ memberId: string }> },
) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const { memberId } = await context.params;
    if (!isUuid(memberId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const removed = await removeGroupMember(admin, session.userId, session.email, memberId);
    if (!removed.ok) {
      return NextResponse.json({ error: removed.error }, { status: removed.status });
    }
    return NextResponse.json(removed.group);
  } catch (error) {
    return capturedRouteError(error, "No se pudo quitar a la persona", { route: "grupo/members/memberId" });
  }
}
