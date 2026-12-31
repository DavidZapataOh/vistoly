import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = {
  insertError: null as { code?: string; message: string } | null,
  order: null as Record<string, unknown> | null,
  rpcError: null as { message: string } | null,
  rpcData: "paid" as string | null,
  succeeded: null as { id: string } | null,
  inserts: [] as Array<{ table: string; row: unknown }>,
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      const builder = {
        insert(row: unknown) {
          state.inserts.push({ table, row });
          return Promise.resolve({ error: state.insertError });
        },
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        contains() {
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          if (table === "orders") return { data: state.order };
          if (table === "event_logs") return { data: state.succeeded };
          return { data: null };
        },
      };
      return builder;
    },
    async rpc() {
      if (state.rpcError) return { data: null, error: state.rpcError };
      return { data: state.rpcData, error: null };
    },
  }),
}));

describe("supabase payment store", () => {
  beforeEach(() => {
    state.insertError = null;
    state.order = null;
    state.rpcError = null;
    state.rpcData = "paid";
    state.succeeded = null;
    state.inserts = [];
  });

  it("treats a duplicate payment event as already recorded", async () => {
    const { createSupabasePaymentStore } = await import("@/lib/payments/store");
    const store = createSupabasePaymentStore();
    await expect(
      store.insertEvent({ providerTxId: "tx", status: "SALE_APPROVED", checksum: "abc" }),
    ).resolves.toBe("inserted");
    state.insertError = { code: "23505", message: "duplicate" };
    await expect(
      store.insertEvent({ providerTxId: "tx", status: "SALE_APPROVED", checksum: "abc" }),
    ).resolves.toBe("duplicate");
    state.insertError = { message: "boom" };
    await expect(
      store.insertEvent({ providerTxId: "tx", status: "SALE_APPROVED", checksum: "abc" }),
    ).rejects.toEqual({ message: "boom" });
  });

  it("maps an order and returns null when the reference is unknown", async () => {
    const { createSupabasePaymentStore } = await import("@/lib/payments/store");
    const store = createSupabasePaymentStore();
    await expect(store.getOrderByReference("missing")).resolves.toBeNull();
    state.order = {
      id: "order-1",
      reference: "ref-1",
      amount_cop: 199000,
      status: "pendiente",
      group_id: "group-1",
      payment_link: "LNK_1",
    };
    await expect(store.getOrderByReference("ref-1")).resolves.toEqual({
      id: "order-1",
      reference: "ref-1",
      amountCop: 199000,
      status: "pendiente",
      groupId: "group-1",
      paymentLink: "LNK_1",
    });
    await expect(store.getOrderByPaymentLink("LNK_1")).resolves.toMatchObject({ paymentLink: "LNK_1" });
  });

  it("marks paid, failed, refunded, and review, and records the success event once", async () => {
    const { createSupabasePaymentStore } = await import("@/lib/payments/store");
    const store = createSupabasePaymentStore();
    await expect(
      store.markPaid({
        orderId: "order-1",
        providerTxId: "tx",
        amountInCents: 19900000,
        rawEventId: "evt",
      }),
    ).resolves.toBe("paid");
    await store.markFailed("order-1");
    await store.markRefunded("order-1");
    await store.markReview("order-1");
    await expect(store.hasPaymentSucceeded("order-1")).resolves.toBe(false);
    state.succeeded = { id: "evt-1" };
    await expect(store.hasPaymentSucceeded("order-1")).resolves.toBe(true);
    await store.recordPaymentSucceeded("order-1");
    await store.logEvent({ type: "bold_sale_rejected", payload: { order_id: "order-1" } });
    expect(state.inserts.some((item) => item.table === "event_logs")).toBe(true);

    state.rpcError = { message: "rpc failed" };
    await expect(store.markFailed("order-1")).rejects.toEqual({ message: "rpc failed" });
  });
});
