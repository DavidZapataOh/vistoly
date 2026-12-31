import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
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
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { requireUserId } from "@/lib/vault/session";
import { attributeGroupFromRequest } from "@/lib/agencies/attribution";
import { consumeRateLimit, clientIp } from "@/lib/security/rate-limit";
import { TURNSTILE_CHECKOUT_ACTION, verifyTurnstileToken } from "@/lib/security/turnstile";
import { capturedRouteError, captureHandledServerError } from "@/lib/observability/route-error";

function newReference(): string {
  return `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    const personalConsentGranted = await hasPersonalDataConsent(admin, session.userId);
    const state = await loadCheckoutState(admin, session.userId);
    if (!state) {
      return NextResponse.json({ error: "Grupo no encontrado", personalConsentGranted }, { status: 404 });
    }
    return NextResponse.json({ ...state, personalConsentGranted });
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el checkout", { route: "checkout-get" });
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const userId = session.userId;

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const allowed = await consumeRateLimit(admin, `checkout:${userId}`, 8, 60);
    if (!allowed) {
      return NextResponse.json({ error: "Demasiados intentos. Espera un minuto." }, { status: 429 });
    }
    const turnstile = await verifyTurnstileToken({
      token: body.turnstileToken,
      ip: clientIp(request),
      expectedAction: TURNSTILE_CHECKOUT_ACTION,
    });
    if (!turnstile.ok) {
      return NextResponse.json({ error: "No se pudo verificar el desafío antiabuso" }, { status: 403 });
    }
    let groupId = typeof body.groupId === "string" ? body.groupId : "";
    if (groupId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(groupId)) {
      return NextResponse.json({ error: "groupId inválido" }, { status: 400 });
    }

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
        {
          error: "dossier_not_ready",
          message: pendingTravelers.some((traveler) => traveler.status === "minor_turned_adult")
            ? "Esta persona ya cumplió 18 años. Debe entrar con su propia cuenta y aceptar sus autorizaciones de datos personales antes de pagar o generar el DS-160. El representante ya no puede autorizar por ella."
            : "El expediente todavía no está listo. Completa los campos obligatorios antes de pagar.",
          pendingTravelers,
        },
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

    const { data: rpcOrder, error: rpcError } = await admin.rpc("create_or_get_ds160_order", {
      p_group_id: groupId,
      p_people_count: people,
      p_amount_cop: amountCop,
      p_reference: reference,
    });
    const rpcPayload = rpcOrder as
      | {
          status?: string;
          order_id?: string;
          reference?: string;
          amount_cop?: number;
          payment_link?: string | null;
        }
      | null;

    let order: { id: string; reference: string; amount_cop: number; payment_link?: string | null } | null = null;
    if (!rpcError && rpcPayload?.order_id && rpcPayload.reference) {
      if (rpcPayload.status === "already_paid") {
        return NextResponse.json({
          orderId: rpcPayload.order_id,
          reference: rpcPayload.reference,
          amountCop: rpcPayload.amount_cop ?? amountCop,
          paid: true,
          checkoutUrl: null,
          redirectTo: "/ds160",
        });
      }
      order = {
        id: rpcPayload.order_id,
        reference: rpcPayload.reference,
        amount_cop: rpcPayload.amount_cop ?? amountCop,
        payment_link: rpcPayload.payment_link ?? null,
      };
    } else {
      const inserted = await admin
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
      order = inserted.data;
      if (inserted.error || !order) {
        await captureHandledServerError(inserted.error ?? new Error("checkout order insert failed"), {
          route: "checkout",
        });
        return NextResponse.json({ error: "No se pudo crear el pedido" }, { status: 500 });
      }
    }

    if (!order) {
      await captureHandledServerError(new Error("checkout order missing"), { route: "checkout" });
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
        await captureHandledServerError(paidError, { route: "checkout" });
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

    const reusedLink = typeof order.payment_link === "string" ? order.payment_link.trim() : "";
    const link = reusedLink
      ? {
          paymentLink: reusedLink,
          url: boldSimulationEnabled()
            ? `${(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3100").replace(/\/$/, "")}/checkout/sandbox?order=${order.id}&ref=${order.reference}`
            : `https://checkout.bold.co/${reusedLink}`,
        }
      : await createPaymentLink({
          amountCop: order.amount_cop,
          reference: order.reference,
          people,
          orderId: order.id,
        });

    const { error: linkError } = reusedLink
      ? { error: null }
      : await admin
          .from("orders")
          .update({ payment_link: link.paymentLink, provider: "bold" })
          .eq("id", order.id);
    if (linkError) {
      await captureHandledServerError(linkError, { route: "checkout" });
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
    return capturedRouteError(error, "No se pudo crear el pago", { route: "checkout" });
  }
}
