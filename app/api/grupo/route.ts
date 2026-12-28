import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { loadGroupState } from "@/lib/expediente/service";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    const group = await loadGroupState(admin, session.userId, session.email);
    return NextResponse.json(group);
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el grupo", { route: "grupo" });
  }
}
