import { NextResponse } from "next/server";
import { buildDs160VerificationPdf } from "@/lib/ds160/pdf";
import { generateDs160Pdf, recordDs160FinalGenerated } from "@/lib/ds160/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";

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
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo generar el PDF" }, { status: 500 });
  }
}
