import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";
import { loadExpedienteHub } from "@/lib/expediente/service";
import { isUuid } from "@/lib/vault/consent";

export async function GET(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const url = new URL(request.url);
    const travelerId = url.searchParams.get("travelerId");
    if (travelerId && !isUuid(travelerId)) {
      return NextResponse.json({ error: "Viajero inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const hub = await loadExpedienteHub(admin, session.userId, session.email, travelerId);
    return NextResponse.json(hub);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo leer el expediente" }, { status: 500 });
  }
}
