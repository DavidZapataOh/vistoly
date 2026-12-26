import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { captureServerEvent } from "@/lib/analytics/server";
import {
  boldIdentityKey,
  getPaymentLinkStatus,
  signBoldWebhook,
  boldWebhookSecret,
} from "@/lib/payments/bold";
import { processBoldEvent } from "@/lib/payments/process-event";
import { createSupabasePaymentStore } from "@/lib/payments/store";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const received = Buffer.from(header);
  const wanted = Buffer.from(expected);
  if (received.length !== wanted.length) return false;
  return timingSafeEqual(received, wanted);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  // Reconcile whenever Bold credentials exist, including sandbox. Empty sandbox
  // webhook secrets are valid; a missing production secret still skips.
  if (!boldIdentityKey()) {
    return NextResponse.json({ ok: true, skipped: true, reason: "bold_unconfigured" });
  }

  const webhookSecret = boldWebhookSecret();
  if (webhookSecret === undefined) {
    return NextResponse.json({ ok: true, skipped: true, reason: "bold_unconfigured" });
  }

  try {
    const admin = createAdminClient();
    const { data: pending } = await admin
      .from("orders")
      .select("id, reference, amount_cop, status, payment_link")
      .eq("status", "pendiente")
      .limit(50);

    const store = createSupabasePaymentStore();
    let closed = 0;

    for (const order of pending ?? []) {
      if (!order.payment_link) continue;
      let details;
      try {
        details = await getPaymentLinkStatus(order.payment_link);
      } catch {
        continue;
      }

      if (details.status !== "PAID" && details.status !== "REJECTED") continue;

      const eventType = details.status === "PAID" ? "SALE_APPROVED" : "SALE_REJECTED";
      const rawBody = JSON.stringify({
        id: `reconcile_${order.id}_${details.transactionId ?? details.id}`,
        type: eventType,
        subject: details.transactionId ?? details.id,
        data: {
          payment_id: details.transactionId ?? details.id,
          amount: { currency: "COP", total: details.total || order.amount_cop },
          payment_method: details.paymentMethod,
          metadata: { reference: order.reference },
        },
      });

      const result = await processBoldEvent({
        rawBody,
        signatureHeader: signBoldWebhook(rawBody, webhookSecret),
        webhookSecret,
        store,
        captureSucceeded: async ({ orderId, groupId, amountCop }) => {
          await captureServerEvent({
            event: "payment_succeeded",
            distinctId: groupId,
            properties: { order_id: orderId, amount_cop: amountCop },
          });
        },
      });
      if (result.body.transition === "paid") closed += 1;
    }

    return NextResponse.json({ ok: true, checked: pending?.length ?? 0, closed });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ ok: true, skipped: true, reason: "supabase_unconfigured" });
    }
    return NextResponse.json({ error: "No se pudo conciliar" }, { status: 500 });
  }
}
