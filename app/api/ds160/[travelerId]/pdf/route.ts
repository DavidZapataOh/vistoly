import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { buildDs160VerificationPdf } from "@/lib/ds160/pdf";
import { generateDs160Pdf, recordDs160FinalGenerated } from "@/lib/ds160/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export const runtime = "nodejs";

export async function GET(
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
    const generated = await generateDs160Pdf(admin, session.userId, travelerId);
    if (!generated.ok) {
      return NextResponse.json({ error: generated.error }, { status: generated.status });
    }

    const bytes = await buildDs160VerificationPdf({ pages: generated.pages });
    await recordDs160FinalGenerated(admin, generated.application, travelerId);
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="vistoly-ds160-verificacion.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo generar el PDF", { route: "ds160/travelerId/pdf" });
  }
}
