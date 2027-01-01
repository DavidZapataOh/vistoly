import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { saveTravelerAnswers } from "@/lib/expediente/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { parsePassportVaultPayload } from "@/lib/vault/passport-payload";
import { savePassportToVault } from "@/lib/vault/save-passport";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { hasCurrentSensitiveConsent } from "@/lib/vault/sensitive-consent";
import { requireUserId } from "@/lib/vault/session";
import { prefillFromMrz } from "@/lib/visa-engine/mapping";

const SENSITIVE_CONSENT_REQUIRED =
  "Necesitas autorizar el tratamiento de los datos sensibles del pasaporte para continuar. Si prefieres, puedes escribir los datos a mano.";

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

    const admin = createAdminClient();
    const { consumeRateLimit, RATE_LIMIT_UNAVAILABLE } = await import("@/lib/security/rate-limit");
    if (!(await consumeRateLimit(admin, `vault-passport:${session.userId}`, 10, 60))) {
      return NextResponse.json({ error: RATE_LIMIT_UNAVAILABLE }, { status: 429 });
    }
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const allowed = await hasCurrentSensitiveConsent(admin, session.userId);
    if (!allowed) {
      return NextResponse.json({ error: SENSITIVE_CONSENT_REQUIRED }, { status: 403 });
    }

    const parsed = parsePassportVaultPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const saved = await savePassportToVault(admin, session.userId, session.email, parsed.payload);
    if (!saved.ok) {
      return NextResponse.json({ error: saved.error }, { status: saved.status });
    }
    // The traveler just confirmed these, so they replace anything half typed in the dossier.
    await saveTravelerAnswers(admin, session.userId, saved.travelerId, prefillFromMrz(parsed.payload.fields));

    return NextResponse.json({
      ok: true,
      travelerId: saved.travelerId,
      documentIds: saved.documentIds,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo procesar el pasaporte", { route: "vault/passport" });
  }
}
