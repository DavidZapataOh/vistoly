import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { listPendingCheckoutTravelers } from "@/lib/ds160/service";
import { loadCheckoutState } from "@/lib/payments/checkout-state";
import { amountDueNowCop, buildGroupQuote } from "@/lib/payments/orders";
import { integritySignature, wompiConfigured } from "@/lib/payments/wompi";
import type { PaymentIntent } from "@/lib/payments/types";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";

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
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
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
    const quote = buildGroupQuote({
      groupId,
      members: Array.from({ length: people }, () => ({ isSecondAttempt: false })),
      includeRadar: body.includeRadar === true,
      clientAmountCop: body.amountCop ?? body.amount ?? body.total,
    });
    const amountCop = amountDueNowCop(quote, "ds160");
    const reference = newReference();

    const { data: order, error: orderError } = await admin
      .from("orders")
      .insert({
        group_id: groupId,
        kind: "ds160",
        amount_cop: amountCop,
        people_count: people,
        reference,
        status: "pendiente",
      })
      .select("id, reference, amount_cop")
      .single();

    if (orderError || !order) {
      return NextResponse.json({ error: "No se pudo crear el pedido" }, { status: 500 });
    }

    const amountInCents = order.amount_cop * 100;
    const integritySecret = process.env.WOMPI_INTEGRITY_SECRET;
    const intent: PaymentIntent & {
      publicKey: string | null;
      sandboxReady: boolean;
      quote: typeof quote;
    } = {
      orderId: order.id,
      reference: order.reference,
      amountInCents,
      currency: "COP",
      integritySignature: integritySecret
        ? integritySignature({
            reference: order.reference,
            amountInCents,
            integritySecret,
          })
        : "",
      publicKey: process.env.NEXT_PUBLIC_WOMPI_PUBLIC_KEY ?? null,
      sandboxReady: wompiConfigured(),
      quote,
    };

    return NextResponse.json(intent);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo crear el pago" }, { status: 500 });
  }
}
