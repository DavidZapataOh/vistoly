import { capturedRouteError, captureHandledServerError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";
import { resolveOwnedTraveler } from "@/lib/vault/travelers";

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

    if (typeof body.keepVault !== "boolean") {
      return NextResponse.json({ error: "Falta keepVault" }, { status: 400 });
    }

    const admin = createAdminClient();
    const travelerId = typeof body.travelerId === "string" ? body.travelerId : undefined;
    const traveler = await resolveOwnedTraveler(admin, session.userId, travelerId);
    if (!traveler) {
      return NextResponse.json({ error: "Viajero no encontrado" }, { status: 404 });
    }

    const { error } = await admin
      .from("travelers")
      .update({ keep_vault: body.keepVault })
      .eq("id", traveler.id)
      .eq("owner_id", session.userId);
    if (error) {
      await captureHandledServerError(error, { route: "vault/preferences" });
      return NextResponse.json({ error: "No se pudo guardar la preferencia" }, { status: 500 });
    }

    return NextResponse.json({ keepVault: body.keepVault, travelerId: traveler.id });
  } catch (error) {
    return capturedRouteError(error, "No se pudo guardar la preferencia", { route: "vault/preferences" });
  }
}
