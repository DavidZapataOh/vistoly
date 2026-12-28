import { describe, expect, it } from "vitest";
import { signBoldWebhook } from "@/lib/payments/bold";
import { processBoldEvent, type PaymentOrder, type PaymentStore } from "@/lib/payments/process-event";

const SECRET = "test_bold_webhook_secret";

function memoryStore(order: PaymentOrder) {
  const events = new Set<string>();
  const succeeded = new Set<string>();
  const logs: Array<{ type: string; payload: Record<string, unknown> }> = [];
  let current = { ...order };
  const captures: string[] = [];

  const store: PaymentStore = {
    async insertEvent(input) {
      const key = `${input.providerTxId}|${input.status}|${input.checksum}`;
      if (events.has(key)) return "duplicate";
      events.add(key);
      return "inserted";
    },
    async getOrderByReference(reference) {
      return current.reference === reference ? current : null;
    },
    async getOrderByPaymentLink(paymentLink) {
      return current.paymentLink === paymentLink ? current : null;
    },
    async markPaid() {
      if (current.status === "pagado") return "already_paid";
      if (current.status !== "pendiente" && current.status !== "fallido") return current.status;
      current = { ...current, status: "pagado" };
      return "paid";
    },
    async markFailed() {
      if (current.status === "pendiente") current = { ...current, status: "fallido" };
    },
    async markRefunded() {
      if (current.status === "pagado" || current.status === "revision") {
        current = { ...current, status: "reembolsado" };
      }
    },
    async markReview() {
      current = { ...current, status: "revision" };
    },
    async hasPaymentSucceeded(orderId) {
      return succeeded.has(orderId);
    },
    async recordPaymentSucceeded(orderId) {
      succeeded.add(orderId);
    },
    async logEvent(input) {
      logs.push(input);
    },
  };

  return {
    store,
    captures,
    logs,
    get order() {
      return current;
    },
  };
}

function signedEvent(input: {
  id: string;
  type: "SALE_APPROVED" | "SALE_REJECTED" | "VOID_APPROVED" | "VOID_REJECTED";
  paymentId: string;
  amountTotal: number;
  reference: string;
  currency?: string;
  paymentMethod?: string;
}) {
  const rawBody = JSON.stringify({
    id: input.id,
    type: input.type,
    subject: input.paymentId,
    data: {
      payment_id: input.paymentId,
      amount: { currency: input.currency ?? "COP", total: input.amountTotal },
      payment_method: input.paymentMethod ?? "PSE",
      metadata: { reference: input.reference },
    },
  });
  return { rawBody, signature: signBoldWebhook(rawBody, SECRET) };
}

const pendingOrder: PaymentOrder = {
  id: "order-1",
  reference: "vis_abc",
  amountCop: 199000,
  status: "pendiente",
  groupId: "group-1",
  paymentLink: "LNK_TEST",
};

describe("Bold webhook", () => {
  it("unlocks the order when SALE_APPROVED matches the stored COP amount", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-1",
      type: "SALE_APPROVED",
      paymentId: "pay-1",
      amountTotal: 199000,
      reference: "vis_abc",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });

    expect(result.httpStatus).toBe(200);
    expect(memory.order.status).toBe("pagado");
    expect(memory.captures).toEqual(["payment_succeeded"]);
  });

  it("resolves the order when Bold sends the payment link as metadata.reference", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-lnk",
      type: "SALE_APPROVED",
      paymentId: "pay-lnk",
      amountTotal: 199000,
      reference: "LNK_TEST",
      paymentMethod: "CARD_WEB",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(200);
    expect(memory.order.status).toBe("pagado");
  });

  it("treats a duplicate webhook as idempotent and does not emit payment_succeeded twice", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-1",
      type: "SALE_APPROVED",
      paymentId: "pay-1",
      amountTotal: 199000,
      reference: "vis_abc",
    });

    await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });
    const second = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });

    expect(second.body.duplicate).toBe(true);
    expect(memory.order.status).toBe("pagado");
    expect(memory.captures).toEqual(["payment_succeeded"]);
  });

  it("fulfills a paid order when a duplicate webhook arrives after a lost first attempt", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-lost",
      type: "SALE_APPROVED",
      paymentId: "pay-lost",
      amountTotal: 199000,
      reference: "vis_abc",
    });
    await memory.store.insertEvent({
      providerTxId: "pay-lost",
      status: "SALE_APPROVED",
      checksum: "evt-lost",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.body.duplicate).toBe(true);
    expect(memory.order.status).toBe("pagado");
  });

  it("rejects an invalid signature with 401 and writes nothing", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-1",
      type: "SALE_APPROVED",
      paymentId: "pay-1",
      amountTotal: 199000,
      reference: "vis_abc",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: "00".repeat(32),
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(401);
    expect(memory.order.status).toBe("pendiente");
  });

  it("rejects a missing signature header", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-1",
      type: "SALE_APPROVED",
      paymentId: "pay-1",
      amountTotal: 199000,
      reference: "vis_abc",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(401);
    expect(memory.order.status).toBe("pendiente");
  });

  it("flags an amount mismatch for review and does not unlock", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-1",
      type: "SALE_APPROVED",
      paymentId: "pay-1",
      amountTotal: 19900000,
      reference: "vis_abc",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.body.review).toBe(true);
    expect(memory.order.status).toBe("revision");
  });

  it("keeps the order pendiente after SALE_REJECTED so the same link can be retried", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-rej",
      type: "SALE_REJECTED",
      paymentId: "pay-rej",
      amountTotal: 199000,
      reference: "vis_abc",
      paymentMethod: "NEQUI",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body.retryable).toBe(true);
    expect(memory.order.status).toBe("pendiente");
    expect(memory.logs[0]?.type).toBe("bold_sale_rejected");
  });

  it("marks the order paid when SALE_APPROVED follows SALE_REJECTED on the same reference", async () => {
    const memory = memoryStore(pendingOrder);
    const rejected = signedEvent({
      id: "evt-rej-retry",
      type: "SALE_REJECTED",
      paymentId: "pay-rej-retry",
      amountTotal: 199000,
      reference: "vis_abc",
    });
    await processBoldEvent({
      rawBody: rejected.rawBody,
      signatureHeader: rejected.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    const approved = signedEvent({
      id: "evt-approved-retry",
      type: "SALE_APPROVED",
      paymentId: "pay-approved-retry",
      amountTotal: 199000,
      reference: "vis_abc",
    });
    const result = await processBoldEvent({
      rawBody: approved.rawBody,
      signatureHeader: approved.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(200);
    expect(memory.order.status).toBe("pagado");
  });

  it("accepts a Bold sandbox webhook signed with an empty secret", async () => {
    const memory = memoryStore(pendingOrder);
    const rawBody = JSON.stringify({
      id: "evt-sandbox-empty",
      type: "SALE_APPROVED",
      subject: "pay-sandbox-empty",
      data: {
        payment_id: "pay-sandbox-empty",
        amount: { currency: "COP", total: 199000 },
        payment_method: "PSE",
        metadata: { reference: "vis_abc" },
      },
    });
    const result = await processBoldEvent({
      rawBody,
      signatureHeader: signBoldWebhook(rawBody, ""),
      webhookSecret: "",
      store: memory.store,
    });

    expect(result.httpStatus).toBe(200);
    expect(memory.order.status).toBe("pagado");
  });

  it("fails closed with 503 when the webhook secret is missing", async () => {
    const memory = memoryStore(pendingOrder);
    const event = signedEvent({
      id: "evt-missing-secret",
      type: "SALE_APPROVED",
      paymentId: "pay-missing-secret",
      amountTotal: 199000,
      reference: "vis_abc",
    });
    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: undefined,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(503);
    expect(memory.order.status).toBe("pendiente");
  });

  it("marks VOID_APPROVED as refunded after a paid order", async () => {
    const memory = memoryStore({ ...pendingOrder, status: "pagado" });
    const event = signedEvent({
      id: "evt-void",
      type: "VOID_APPROVED",
      paymentId: "pay-void",
      amountTotal: 199000,
      reference: "vis_abc",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(200);
    expect(memory.order.status).toBe("reembolsado");
  });

  it("logs VOID_REJECTED without mutating a paid order", async () => {
    const memory = memoryStore({ ...pendingOrder, status: "pagado" });
    const event = signedEvent({
      id: "evt-void-rej",
      type: "VOID_REJECTED",
      paymentId: "pay-void-rej",
      amountTotal: 199000,
      reference: "vis_abc",
    });

    const result = await processBoldEvent({
      rawBody: event.rawBody,
      signatureHeader: event.signature,
      webhookSecret: SECRET,
      store: memory.store,
    });

    expect(result.body.logged).toBe(true);
    expect(memory.order.status).toBe("pagado");
    expect(memory.logs[0]?.type).toBe("bold_void_rejected");
  });
});
