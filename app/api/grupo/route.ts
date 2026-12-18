import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";
import { loadGroupState } from "@/lib/expediente/service";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    const group = await loadGroupState(admin, session.userId, session.email);
    return NextResponse.json(group);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo leer el grupo" }, { status: 500 });
  }
}
