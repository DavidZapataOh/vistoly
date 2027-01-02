import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { translateDs160Texts } from "@/lib/ds160/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export const maxDuration = 45;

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
    const translated = await translateDs160Texts(admin, session.userId, travelerId);
    if (!translated.ok) {
      return NextResponse.json({ error: translated.error }, { status: translated.status });
    }
    return NextResponse.json({ pending: translated.pending, problem: translated.problem });
  } catch (error) {
    return capturedRouteError(error, "No se pudo traducir", { route: "ds160/travelerId/translate" });
  }
}
