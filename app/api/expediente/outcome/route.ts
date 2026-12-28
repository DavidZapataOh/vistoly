import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { loadOutcomeCards } from "@/lib/outcome/service";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    const payload = await loadOutcomeCards(admin, session.userId);
    return NextResponse.json(payload);
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el resultado", { route: "expediente/outcome" });
  }
}
