import { NextResponse } from "next/server";
import { signDs160Application } from "@/lib/ds160/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";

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
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo marcar como firmado" }, { status: 500 });
  }
}
