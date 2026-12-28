import { NextResponse } from "next/server";
import { activateRadar, loadRadarState, patchRadar, revokeRadar } from "@/lib/ais-radar/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { captureServerException } from "@/lib/observability/sentry";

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
    const state = await loadRadarState(admin, session.userId);
    return NextResponse.json(stripSecrets(state as unknown as Record<string, unknown>));
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo leer el radar" }, { status: 500 });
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
    await captureServerException(error, { route: "radar-activate" });
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo activar el radar" }, { status: 500 });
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
    const result = await patchRadar(admin, session.userId, body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ subscription: result.subscription });
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo actualizar el radar" }, { status: 500 });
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
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo revocar el radar" }, { status: 500 });
  }
}
