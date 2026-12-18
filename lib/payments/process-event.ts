import type { WompiEventPayload } from "./wompi";
import { transactionFromEvent, verifyEventChecksum } from "./wompi";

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
}

export interface PaymentStore {
  insertEvent(input: {
    wompiTxId: string;
    status: string;
    checksum: string;
  }): Promise<"inserted" | "duplicate">;
  getOrderByReference(reference: string): Promise<PaymentOrder | null>;
  markPaid(input: {
    orderId: string;
    wompiTxId: string;
    amountInCents: number;
    rawEventId: string;
  }): Promise<"paid" | "already_paid" | string>;
  markReview(orderId: string): Promise<void>;
  hasPaymentSucceeded(orderId: string): Promise<boolean>;
  recordPaymentSucceeded(orderId: string): Promise<void>;
}

export interface ProcessResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

export async function processWompiEvent(input: {
  payload: WompiEventPayload;
  headerChecksum?: string | null;
  eventsSecret: string | undefined;
  store: PaymentStore;
  distinctId?: string;
  captureSucceeded?: PaymentSucceededCapture;
}): Promise<ProcessResult> {
  if (!input.eventsSecret) {
    return { httpStatus: 503, body: { error: "Wompi no está configurado" } };
  }

  const valid = verifyEventChecksum(input.payload, input.eventsSecret, input.headerChecksum);
  if (!valid) {
    return { httpStatus: 401, body: { error: "Firma inválida" } };
  }

  const transaction = transactionFromEvent(input.payload);
  if (!transaction) {
    return { httpStatus: 400, body: { error: "Evento incompleto" } };
  }

  const checksum = (input.headerChecksum || input.payload.signature?.checksum || "").toLowerCase();
  const inserted = await input.store.insertEvent({
    wompiTxId: transaction.id,
    status: transaction.status,
    checksum,
  });

  if (inserted === "duplicate") {
    return { httpStatus: 200, body: { ok: true, duplicate: true } };
  }

  const order = await input.store.getOrderByReference(transaction.reference);
  if (!order) {
    return { httpStatus: 200, body: { ok: true, ignored: true } };
  }

  const expectedCents = order.amountCop * 100;
  if (transaction.amountInCents !== expectedCents || transaction.currency !== "COP") {
    await input.store.markReview(order.id);
    return { httpStatus: 200, body: { ok: true, review: true } };
  }

  if (transaction.status !== "APPROVED") {
    return { httpStatus: 200, body: { ok: true, status: transaction.status } };
  }

  const transition = await input.store.markPaid({
    orderId: order.id,
    wompiTxId: transaction.id,
    amountInCents: transaction.amountInCents,
    rawEventId: checksum,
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
