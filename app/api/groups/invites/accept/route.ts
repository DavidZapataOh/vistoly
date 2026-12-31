import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { acceptGroupInvite, loadInvitePreview } from "@/lib/groups/invites";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { requireUserId } from "@/lib/vault/session";

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get("token") ?? "";
    if (!token) return NextResponse.json({ error: "Invitación inválida" }, { status: 400 });
    const admin = createAdminClient();
    const preview = await loadInvitePreview(admin, token);
    if (!preview.ok) return NextResponse.json({ error: preview.error }, { status: preview.status });
    return NextResponse.json(preview);
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer la invitación", { route: "groups/invites/accept" });
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: { token?: unknown } = {};
    try {
      body = (await request.json()) as { token?: unknown };
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }
    const token = typeof body.token === "string" ? body.token : "";
    if (!token) return NextResponse.json({ error: "Invitación inválida" }, { status: 400 });

    const admin = createAdminClient();
    const { consumeRateLimit, RATE_LIMIT_UNAVAILABLE } = await import("@/lib/security/rate-limit");
    if (!(await consumeRateLimit(admin, `group-invite-accept:${session.userId}`, 10, 60))) {
      return NextResponse.json({ error: RATE_LIMIT_UNAVAILABLE }, { status: 429 });
    }
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const accepted = await acceptGroupInvite(admin, session.userId, session.email, token);
    if (!accepted.ok) return NextResponse.json({ error: accepted.error }, { status: accepted.status });
    return NextResponse.json(accepted);
  } catch (error) {
    return capturedRouteError(error, "No se pudo aceptar la invitación", { route: "groups/invites/accept" });
  }
}
