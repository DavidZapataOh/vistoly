import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createGroupInvite, listGroupInvites, revokeGroupInvite } from "@/lib/groups/invites";
import { isUuid } from "@/lib/vault/consent";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";
import { ensureOwnerWorkspace } from "@/lib/expediente/workspace";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    await ensureOwnerWorkspace(admin, session.userId, session.email);
    const listed = await listGroupInvites(admin, session.userId);
    if (!listed.ok) return NextResponse.json({ error: listed.error }, { status: listed.status });
    return NextResponse.json(listed);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudieron leer las invitaciones" }, { status: 500 });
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
    await ensureOwnerWorkspace(admin, session.userId, session.email);
    const created = await createGroupInvite(admin, session.userId, {
      invitedLabel: typeof body.invitedLabel === "string" ? body.invitedLabel : null,
    });
    if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status });
    return NextResponse.json(created);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo crear la invitación" }, { status: 500 });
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
    const revoked = await revokeGroupInvite(admin, session.userId, inviteId);
    if (!revoked.ok) return NextResponse.json({ error: revoked.error }, { status: revoked.status });
    return NextResponse.json(revoked);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo revocar la invitación" }, { status: 500 });
  }
}
