import { NextResponse } from "next/server";
import { captureServerEvent } from "@/lib/analytics/server";
import { boldWebhookSecret } from "@/lib/payments/bold";
import { processBoldEvent } from "@/lib/payments/process-event";
import { createSupabasePaymentStore } from "@/lib/payments/store";

export async function POST(request: Request) {
  const rawBody = await request.text();

  try {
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
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo procesar el evento" }, { status: 500 });
  }
}
