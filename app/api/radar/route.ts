import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { activateRadar, loadRadarState, patchRadar, revokeRadar } from "@/lib/ais-radar/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export const runtime = "nodejs";

function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
  return request.headers.get("x-real-ip");
}

function stripSecrets<T extends Record<string, unknown>>(payload: T): T {
  const clone = { ...payload };
  delete clone.ais_email_enc;
  delete clone.ais_password_enc;
  delete clone.ais_session_enc;
  delete clone.aisEmailEnc;
  delete clone.aisPasswordEnc;
  delete clone.aisSessionEnc;
  return clone;
}

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const state = await loadRadarState(admin, session.userId);
    return NextResponse.json(stripSecrets(state as unknown as Record<string, unknown>));
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el radar", { route: "radar" });
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const allowed = await consumeRateLimit(admin, `radar-activate:${session.userId}`, 10, 60);
    if (!allowed) {
      return NextResponse.json({ error: "Demasiados intentos. Espera un minuto." }, { status: 429 });
    }
    const result = await activateRadar(
      admin,
      session.userId,
      { ...body, mandateAccepted: body.mandateAccepted },
      clientIp(request),
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ subscription: result.subscription });
  } catch (error) {
    return capturedRouteError(error, "No se pudo activar el radar", { route: "radar" });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }
    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const result = await patchRadar(admin, session.userId, body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ subscription: result.subscription });
  } catch (error) {
    return capturedRouteError(error, "No se pudo actualizar el radar", { route: "radar" });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    const result = await revokeRadar(admin, session.userId, clientIp(request));
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return capturedRouteError(error, "No se pudo revocar el radar", { route: "radar" });
  }
}
