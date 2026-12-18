import { NextResponse } from "next/server";
import { captureServerEvent } from "@/lib/analytics/server";
import { processWompiEvent } from "@/lib/payments/process-event";
import { createSupabasePaymentStore } from "@/lib/payments/store";
import type { WompiEventPayload } from "@/lib/payments/wompi";

export async function POST(request: Request) {
  let payload: WompiEventPayload;
  try {
    payload = (await request.json()) as WompiEventPayload;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  try {
    const result = await processWompiEvent({
      payload,
      headerChecksum: request.headers.get("x-event-checksum"),
      eventsSecret: process.env.WOMPI_EVENTS_SECRET,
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
