import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { listPendingCheckoutTravelers } from "@/lib/ds160/service";
import {
  BoldConfigError,
  assertBoldRuntimeConfig,
  boldConfigured,
  boldSimulationEnabled,
  copToCents,
  createPaymentLink,
} from "@/lib/payments/bold";
import { loadCheckoutState } from "@/lib/payments/checkout-state";
import { quoteMembersForGroup } from "@/lib/payments/group-members";
import { amountDueNowCop, buildGroupQuote } from "@/lib/payments/orders";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";
import { attributeGroupFromRequest } from "@/lib/agencies/attribution";

function newReference(): string {
  return `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    const state = await loadCheckoutState(admin, session.userId);
    if (!state) {
      return NextResponse.json({ error: "Grupo no encontrado" }, { status: 404 });
    }
    return NextResponse.json(state);
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo leer el checkout" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const admin = createAdminClient();
    let groupId = typeof body.groupId === "string" ? body.groupId : "";

    if (!groupId) {
      const { data: group } = await admin
        .from("travel_groups")
        .select("id")
        .eq("owner_id", userId)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      groupId = group?.id ?? "";
    }

    if (!groupId) {
      return NextResponse.json({ error: "No hay un grupo para cotizar" }, { status: 400 });
    }

    const { data: group } = await admin
      .from("travel_groups")
      .select("id, owner_id")
      .eq("id", groupId)
      .maybeSingle();
    if (!group || group.owner_id !== userId) {
      return NextResponse.json({ error: "Grupo no encontrado" }, { status: 404 });
    }

    await attributeGroupFromRequest(admin, groupId);

    const { data: members } = await admin
      .from("group_members")
      .select("traveler_id, role")
      .eq("group_id", groupId);

    const pendingTravelers = await listPendingCheckoutTravelers(admin, groupId, userId);
    if (!members || members.length === 0 || pendingTravelers.length > 0) {
      return NextResponse.json(
        { error: "dossier_not_ready", pendingTravelers },
        { status: 409 },
      );
    }

    const people = Math.max(1, members.length);
    const quoteMembers = await quoteMembersForGroup(admin, groupId);
    const quote = buildGroupQuote({
      groupId,
      members: quoteMembers.length > 0 ? quoteMembers : Array.from({ length: people }, () => ({ isSecondAttempt: false })),
      includeRadar: body.includeRadar === true,
      clientAmountCop: body.amountCop ?? body.amount ?? body.total,
    });
    const amountCop = amountDueNowCop(quote, "ds160");
    const reference = newReference();

    // Missing keys must never invent a paid order. Paid checkout fails closed
    // unless Bold is configured or local simulation is explicitly allowed.
    if (amountCop > 0) {
      try {
        assertBoldRuntimeConfig();
      } catch (error) {
        if (error instanceof BoldConfigError) {
          return NextResponse.json({ error: "Bold no está configurado" }, { status: 503 });
        }
        throw error;
      }
    }

    const { data: order, error: orderError } = await admin
      .from("orders")
      .insert({
        group_id: groupId,
        kind: "ds160",
        amount_cop: amountCop,
        people_count: people,
        reference,
        status: "pendiente",
        provider: "bold",
      })
      .select("id, reference, amount_cop")
      .single();

    if (orderError || !order) {
      return NextResponse.json({ error: "No se pudo crear el pedido" }, { status: 500 });
    }

    // AE6: a verified free second attempt has COP 0 service fee. Mark the order
    // paid without Bold so /ds160 unlocks. The consular fee stays separate.
    if (amountCop === 0) {
      const { error: paidError } = await admin.rpc("mark_order_paid", {
        p_order_id: order.id,
        p_provider_tx_id: `free_second_attempt_${order.id}`,
        p_amount_in_cents: 0,
        p_raw_event_id: `free_second_attempt_${order.id}`,
      });
      if (paidError) {
        return NextResponse.json({ error: "No se pudo activar el segundo intento" }, { status: 500 });
      }
      return NextResponse.json({
        orderId: order.id,
        reference: order.reference,
        amountCop: 0,
        amountInCents: 0,
        currency: "COP",
        checkoutUrl: null,
        sandboxReady: false,
        quote,
        paid: true,
        skipPayment: true,
        redirectTo: "/ds160",
      });
    }

    const link = await createPaymentLink({
      amountCop: order.amount_cop,
      reference: order.reference,
      people,
      orderId: order.id,
    });

    const { error: linkError } = await admin
      .from("orders")
      .update({ payment_link: link.paymentLink, provider: "bold" })
      .eq("id", order.id);
    if (linkError) {
      return NextResponse.json({ error: "No se pudo guardar el link de pago" }, { status: 500 });
    }

    return NextResponse.json({
      orderId: order.id,
      reference: order.reference,
      amountCop: order.amount_cop,
      amountInCents: copToCents(order.amount_cop),
      currency: "COP",
      paymentLink: link.paymentLink,
      checkoutUrl: link.url,
      sandboxReady: boldConfigured() || boldSimulationEnabled(),
      sandboxSimulation: boldSimulationEnabled(),
      quote,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    if (error instanceof BoldConfigError) {
      return NextResponse.json({ error: "Bold no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo crear el pago" }, { status: 500 });
  }
}
