import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createGroupInvite, listGroupInvites, revokeGroupInvite } from "@/lib/groups/invites";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId } from "@/lib/vault/session";
import { ensureOwnerWorkspace } from "@/lib/expediente/workspace";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    await ensureOwnerWorkspace(admin, session.userId, session.email);
    const listed = await listGroupInvites(admin, session.userId);
    if (!listed.ok) return NextResponse.json({ error: listed.error }, { status: listed.status });
    return NextResponse.json(listed);
  } catch (error) {
    return capturedRouteError(error, "No se pudieron leer las invitaciones", { route: "groups/invites" });
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: { invitedLabel?: unknown } = {};
    try {
      body = (await request.json()) as { invitedLabel?: unknown };
    } catch {
      body = {};
    }

    const admin = createAdminClient();
    const { consumeRateLimit, RATE_LIMIT_UNAVAILABLE } = await import("@/lib/security/rate-limit");
    if (!(await consumeRateLimit(admin, `group-invite:${session.userId}`, 10, 60))) {
      return NextResponse.json({ error: RATE_LIMIT_UNAVAILABLE }, { status: 429 });
    }
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    await ensureOwnerWorkspace(admin, session.userId, session.email);
    const created = await createGroupInvite(admin, session.userId, {
      invitedLabel: typeof body.invitedLabel === "string" ? body.invitedLabel : null,
    });
    if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status });
    return NextResponse.json(created);
  } catch (error) {
    return capturedRouteError(error, "No se pudo crear la invitación", { route: "groups/invites" });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const inviteId = new URL(request.url).searchParams.get("id") ?? "";
    if (!isUuid(inviteId)) {
      return NextResponse.json({ error: "Invitación inválida" }, { status: 400 });
    }
    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const revoked = await revokeGroupInvite(admin, session.userId, inviteId);
    if (!revoked.ok) return NextResponse.json({ error: revoked.error }, { status: revoked.status });
    return NextResponse.json(revoked);
  } catch (error) {
    return capturedRouteError(error, "No se pudo revocar la invitación", { route: "groups/invites" });
  }
}
