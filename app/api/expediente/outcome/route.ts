import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";
import { loadOutcomeCards } from "@/lib/outcome/service";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    const payload = await loadOutcomeCards(admin, session.userId);
    return NextResponse.json(payload);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo leer el resultado" }, { status: 500 });
  }
}
