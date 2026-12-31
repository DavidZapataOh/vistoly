import {
  parseBoldWebhookEvent,
  verifyBoldSignature,
  type BoldWebhookEvent,
} from "./bold";

export type PaymentSucceededCapture = (input: {
  orderId: string;
  groupId: string;
  amountCop: number;
}) => Promise<void>;

export interface PaymentOrder {
  id: string;
  reference: string;
  amountCop: number;
  status: string;
  groupId: string;
  paymentLink?: string | null;
}

export interface PaymentStore {
  insertEvent(input: {
    providerTxId: string;
    status: string;
    checksum: string;
  }): Promise<"inserted" | "duplicate">;
  getOrderByReference(reference: string): Promise<PaymentOrder | null>;
  getOrderByPaymentLink(paymentLink: string): Promise<PaymentOrder | null>;
  markPaid(input: {
    orderId: string;
    providerTxId: string;
    amountInCents: number;
    rawEventId: string;
  }): Promise<"paid" | "already_paid" | string>;
  markFailed(orderId: string): Promise<void>;
  markRefunded(orderId: string): Promise<void>;
  markReview(orderId: string): Promise<void>;
  hasPaymentSucceeded(orderId: string): Promise<boolean>;
  recordPaymentSucceeded(orderId: string): Promise<void>;
  logEvent(input: { type: string; payload: Record<string, unknown> }): Promise<void>;
}

export interface ProcessResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

async function resolveOrder(store: PaymentStore, event: BoldWebhookEvent): Promise<PaymentOrder | null> {
  if (event.reference) {
    const byReference = await store.getOrderByReference(event.reference);
    if (byReference) return byReference;
    const byLink = await store.getOrderByPaymentLink(event.reference);
    if (byLink) return byLink;
  }
  return null;
}

export async function processBoldEvent(input: {
  rawBody: string;
  signatureHeader?: string | null;
  webhookSecret: string | undefined;
  store: PaymentStore;
  captureSucceeded?: PaymentSucceededCapture;
}): Promise<ProcessResult> {
  // Empty string is a valid Bold sandbox secret. Only a missing secret fails closed.
  if (input.webhookSecret === undefined) {
    return { httpStatus: 503, body: { error: "Bold no está configurado" } };
  }

  const valid = verifyBoldSignature(input.rawBody, input.signatureHeader, input.webhookSecret);
  if (!valid) {
    return { httpStatus: 401, body: { error: "Firma inválida" } };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody) as unknown;
  } catch {
    return { httpStatus: 400, body: { error: "Cuerpo inválido" } };
  }

  const event = parseBoldWebhookEvent(parsed);
  if (!event) {
    return { httpStatus: 400, body: { error: "Evento incompleto" } };
  }

  const inserted = await input.store.insertEvent({
    providerTxId: event.paymentId,
    status: event.type,
    checksum: event.id,
  });

  if (inserted === "duplicate") {
    // A previous attempt may have recorded the event and then failed before
    // fulfilling the order. Re-run fulfillment so a paid webhook is never lost.
    const duplicateOrder = await resolveOrder(input.store, event);
    if (duplicateOrder && event.type === "SALE_APPROVED" && duplicateOrder.status !== "pagado") {
      if (event.amountTotal === duplicateOrder.amountCop && event.currency === "COP") {
        const transition = await input.store.markPaid({
          orderId: duplicateOrder.id,
          providerTxId: event.paymentId,
          amountInCents: duplicateOrder.amountCop * 100,
          rawEventId: event.id,
        });
        if (transition === "paid") {
          const already = await input.store.hasPaymentSucceeded(duplicateOrder.id);
          if (!already) {
            if (input.captureSucceeded) {
              await input.captureSucceeded({
                orderId: duplicateOrder.id,
                groupId: duplicateOrder.groupId,
                amountCop: duplicateOrder.amountCop,
              });
            }
            await input.store.recordPaymentSucceeded(duplicateOrder.id);
          }
        }
        return { httpStatus: 200, body: { ok: true, duplicate: true, transition } };
      }
    }
    return { httpStatus: 200, body: { ok: true, duplicate: true } };
  }

  const order = await resolveOrder(input.store, event);
  if (!order) {
    return { httpStatus: 200, body: { ok: true, ignored: true } };
  }

  if (event.type === "VOID_REJECTED") {
    await input.store.logEvent({
      type: "bold_void_rejected",
      payload: {
        order_id: order.id,
        payment_id: event.paymentId,
        event_id: event.id,
      },
    });
    return { httpStatus: 200, body: { ok: true, logged: true } };
  }

  if (event.amountTotal !== order.amountCop || event.currency !== "COP") {
    if (event.type === "SALE_APPROVED") {
      await input.store.markReview(order.id);
      return { httpStatus: 200, body: { ok: true, review: true, orderId: order.id, groupId: order.groupId } };
    }
    return { httpStatus: 200, body: { ok: true, ignored: true, reason: "amount_mismatch" } };
  }

  if (event.type === "SALE_REJECTED") {
    // Bold payment links return to ACTIVE after a declined attempt, so the order
    // stays pendiente and a later SALE_APPROVED can still unlock access.
    await input.store.logEvent({
      type: "bold_sale_rejected",
      payload: {
        order_id: order.id,
        payment_id: event.paymentId,
        event_id: event.id,
      },
    });
    return { httpStatus: 200, body: { ok: true, status: "pendiente", retryable: true } };
  }

  if (event.type === "VOID_APPROVED") {
    if (order.status === "pagado" || order.status === "revision") {
      await input.store.markRefunded(order.id);
    }
    return { httpStatus: 200, body: { ok: true, status: "reembolsado" } };
  }

  const transition = await input.store.markPaid({
    orderId: order.id,
    providerTxId: event.paymentId,
    amountInCents: order.amountCop * 100,
    rawEventId: event.id,
  });

  if (transition === "paid") {
    const already = await input.store.hasPaymentSucceeded(order.id);
    if (!already) {
      if (input.captureSucceeded) {
        await input.captureSucceeded({
          orderId: order.id,
          groupId: order.groupId,
          amountCop: order.amountCop,
        });
      }
      await input.store.recordPaymentSucceeded(order.id);
    }
  }

  return { httpStatus: 200, body: { ok: true, transition } };
}
