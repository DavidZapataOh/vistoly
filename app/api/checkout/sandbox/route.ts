import { capturedRouteError, captureHandledServerError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { isLocalSimulationEnabled } from "@/lib/payments/bold";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";

export async function POST(request: Request) {
  // Missing keys must never invent a paid order. Simulation is forbidden on Vercel.
  if (!isLocalSimulationEnabled()) {
    return NextResponse.json({ error: "Bold no está configurado" }, { status: 503 });
  }

  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const reference = typeof body.reference === "string" ? body.reference : "";
    if (!orderId || !reference) {
      return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: order } = await admin
      .from("orders")
      .select("id, reference, amount_cop, status, group_id")
      .eq("id", orderId)
      .maybeSingle();
    if (!order || order.reference !== reference) {
      return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
    }

    const { data: group } = await admin
      .from("travel_groups")
      .select("id, owner_id")
      .eq("id", order.group_id)
      .maybeSingle();
    if (!group || group.owner_id !== session.userId) {
      return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
    }

    const { data: transition, error } = await admin.rpc("mark_order_paid", {
      p_order_id: order.id,
      p_provider_tx_id: `sandbox_${order.id}`,
      p_amount_in_cents: order.amount_cop * 100,
      p_raw_event_id: `sandbox_${order.id}`,
    });
    if (error) {
      await captureHandledServerError(error, { route: "checkout/sandbox" });
      return NextResponse.json({ error: "No se pudo simular el pago" }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      paid: true,
      transition,
      redirectTo: "/ds160",
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo simular el pago", { route: "checkout/sandbox" });
  }
}
