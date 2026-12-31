import { NextResponse } from "next/server";
import { captureServerEvent } from "@/lib/analytics/server";
import { boldWebhookSecret } from "@/lib/payments/bold";
import { processBoldEvent } from "@/lib/payments/process-event";
import { createSupabasePaymentStore } from "@/lib/payments/store";
import { captureServerException } from "@/lib/observability/sentry";
import { consumeRateLimit, clientIp } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const rawBody = await request.text();

  try {
    try {
      const allowed = await consumeRateLimit(createAdminClient(), `bold-webhook:${clientIp(request)}`, 600, 60);
      if (!allowed) {
        return NextResponse.json({ error: "Demasiados intentos. Espera un minuto." }, { status: 429 });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("Faltan NEXT_PUBLIC_SUPABASE") && !message.includes("SERVICE_ROLE")) {
        throw error;
      }
    }
    const result = await processBoldEvent({
      rawBody,
      signatureHeader: request.headers.get("x-bold-signature"),
      webhookSecret: boldWebhookSecret(),
      store: createSupabasePaymentStore(),
      captureSucceeded: async ({ orderId, groupId, amountCop }) => {
        await captureServerEvent({
          event: "payment_succeeded",
          distinctId: groupId,
          properties: { order_id: orderId, amount_cop: amountCop },
        });
      },
    });
    if (result.body.review === true) {
      try {
        const { notifyPaymentReview } = await import("@/lib/payments/retraction-notify");
        await notifyPaymentReview({
          orderId: typeof result.body.orderId === "string" ? result.body.orderId : "unknown",
          groupId: typeof result.body.groupId === "string" ? result.body.groupId : "unknown",
          reason: "amount_or_currency_mismatch",
        });
      } catch {
        // Review lock already happened. Ops mail is best-effort.
      }
    }
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    await captureServerException(error, { route: "bold-webhook" });
    try {
      const { enqueueJob } = await import("@/lib/jobs/queue");
      const { createAdminClient } = await import("@/lib/supabase/admin");
      await enqueueJob(createAdminClient(), "fulfill_payment", { source: "bold-webhook" });
    } catch {
      // The durable queue is best-effort here; Bold will retry the webhook.
    }
    return NextResponse.json({ error: "No se pudo procesar el evento" }, { status: 500 });
  }
}
