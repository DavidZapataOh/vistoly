import { NextResponse } from "next/server";
import { capturedRouteError } from "@/lib/observability/route-error";
import { BoldConfigError } from "@/lib/payments/bold";
import { openRadarPayment } from "@/lib/payments/radar-charge";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { requireUserId } from "@/lib/vault/session";

export const runtime = "nodejs";

export async function POST() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    if (!(await consumeRateLimit(admin, `radar-payment:${session.userId}`, 8, 60))) {
      return NextResponse.json({ error: "Demasiados intentos. Espera un minuto." }, { status: 429 });
    }
    const result = await openRadarPayment(admin, session.userId);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ checkoutUrl: result.checkoutUrl });
  } catch (error) {
    if (error instanceof BoldConfigError) {
      return NextResponse.json({ error: "El pago no está disponible en este momento." }, { status: 503 });
    }
    return capturedRouteError(error, "No se pudo abrir el pago del radar", { route: "radar-payment" });
  }
}
