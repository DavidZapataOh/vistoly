import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { processWompiEvent, type PaymentOrder, type PaymentStore } from "@/lib/payments/process-event";
import { eventChecksum, integritySignature, type WompiEventPayload } from "@/lib/payments/wompi";

const EVENTS_SECRET = "test_events_secret";
const INTEGRITY_SECRET = "test_integrity_secret";

function memoryStore(order: PaymentOrder) {
  const events = new Set<string>();
  const succeeded = new Set<string>();
  let current = { ...order };
  const captures: string[] = [];

  const store: PaymentStore = {
    async insertEvent(input) {
      const key = `${input.wompiTxId}|${input.status}|${input.checksum}`;
      if (events.has(key)) return "duplicate";
      events.add(key);
      return "inserted";
    },
    async getOrderByReference(reference) {
      return current.reference === reference ? current : null;
    },
    async markPaid() {
      if (current.status === "pagado") return "already_paid";
      current = { ...current, status: "pagado" };
      return "paid";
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
  };

  return {
    store,
    captures,
    get order() {
      return current;
    },
  };
}

function signedEvent(input: {
  id: string;
  status: string;
  amountInCents: number;
  reference: string;
  currency?: string;
}): WompiEventPayload {
  const payload: WompiEventPayload = {
    event: "transaction.updated",
    data: {
      transaction: {
        id: input.id,
        status: input.status,
        amount_in_cents: input.amountInCents,
        currency: input.currency ?? "COP",
        reference: input.reference,
      },
    },
    timestamp: 1710000000,
    signature: {
      properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"],
    },
  };
  payload.signature = {
    ...payload.signature,
    checksum: eventChecksum(payload, EVENTS_SECRET),
  };
  return payload;
}

describe("Wompi webhook", () => {
  it("unlocks the order when the approved amount matches", async () => {
    const memory = memoryStore({
      id: "order-1",
      reference: "vis_abc",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
    });
    const payload = signedEvent({
      id: "tx-1",
      status: "APPROVED",
      amountInCents: 19900000,
      reference: "vis_abc",
    });

    const result = await processWompiEvent({
      payload,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });

    expect(result.httpStatus).toBe(200);
    expect(memory.order.status).toBe("pagado");
    expect(memory.captures).toEqual(["payment_succeeded"]);
  });

  it("treats a duplicate webhook as idempotent and does not emit payment_succeeded twice", async () => {
    const memory = memoryStore({
      id: "order-1",
      reference: "vis_abc",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
    });
    const payload = signedEvent({
      id: "tx-1",
      status: "APPROVED",
      amountInCents: 19900000,
      reference: "vis_abc",
    });

    await processWompiEvent({
      payload,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });
    const second = await processWompiEvent({
      payload,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });

    expect(second.body.duplicate).toBe(true);
    expect(memory.order.status).toBe("pagado");
    expect(memory.captures).toEqual(["payment_succeeded"]);
  });

  it("rejects an invalid signature with 401 and writes nothing", async () => {
    const memory = memoryStore({
      id: "order-1",
      reference: "vis_abc",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
    });
    const payload = signedEvent({
      id: "tx-1",
      status: "APPROVED",
      amountInCents: 19900000,
      reference: "vis_abc",
    });
    payload.signature = { ...payload.signature, checksum: "00".repeat(32) };

    const result = await processWompiEvent({
      payload,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
    });

    expect(result.httpStatus).toBe(401);
    expect(memory.order.status).toBe("pendiente");
  });

  it("flags a currency mismatch for review and does not unlock or emit payment_succeeded", async () => {
    const memory = memoryStore({
      id: "order-1",
      reference: "vis_abc",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
    });
    const payload = signedEvent({
      id: "tx-usd",
      status: "APPROVED",
      amountInCents: 19900000,
      currency: "USD",
      reference: "vis_abc",
    });

    const result = await processWompiEvent({
      payload,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body).toEqual({ ok: true, review: true });
    expect(memory.order.status).toBe("revision");
    expect(memory.captures).toEqual([]);
  });

  it("flags an amount mismatch for review and does not unlock", async () => {
    const memory = memoryStore({
      id: "order-1",
      reference: "vis_abc",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
    });
    const payload = signedEvent({
      id: "tx-1",
      status: "APPROVED",
      amountInCents: 100,
      reference: "vis_abc",
    });

    const result = await processWompiEvent({
      payload,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
    });

    expect(result.body.review).toBe(true);
    expect(memory.order.status).toBe("revision");
  });

  it("closes a pending PSE payment during reconciliation", async () => {
    const memory = memoryStore({
      id: "order-1",
      reference: "vis_pse",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
    });

    const pending = signedEvent({
      id: "tx-pse",
      status: "PENDING",
      amountInCents: 19900000,
      reference: "vis_pse",
    });
    await processWompiEvent({
      payload: pending,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
    });
    expect(memory.order.status).toBe("pendiente");

    const approved = signedEvent({
      id: "tx-pse",
      status: "APPROVED",
      amountInCents: 19900000,
      reference: "vis_pse",
    });
    await processWompiEvent({
      payload: approved,
      eventsSecret: EVENTS_SECRET,
      store: memory.store,
      captureSucceeded: async () => {
        memory.captures.push("payment_succeeded");
      },
    });

    expect(memory.order.status).toBe("pagado");
    expect(memory.captures).toEqual(["payment_succeeded"]);
  });

  it("builds a checkout integrity signature from reference, cents, currency, and secret", () => {
    const signature = integritySignature({
      reference: "vis_abc",
      amountInCents: 19900000,
      integritySecret: INTEGRITY_SECRET,
    });
    const expected = createHash("sha256")
      .update(`vis_abc19900000COP${INTEGRITY_SECRET}`)
      .digest("hex");
    expect(signature).toBe(expected);
  });
});
