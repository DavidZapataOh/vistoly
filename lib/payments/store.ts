import "server-only";
import type { Json } from "@/lib/db/types";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PaymentOrder, PaymentStore } from "./process-event";

function mapOrder(data: {
  id: string;
  reference: string;
  amount_cop: number;
  status: string;
  group_id: string;
  payment_link?: string | null;
}): PaymentOrder {
  return {
    id: data.id,
    reference: data.reference,
    amountCop: data.amount_cop,
    status: data.status,
    groupId: data.group_id,
    paymentLink: data.payment_link ?? null,
  };
}

export function createSupabasePaymentStore(): PaymentStore {
  const admin = createAdminClient();

  return {
    async insertEvent(input) {
      const { error } = await admin.from("payment_events").insert({
        provider_tx_id: input.providerTxId,
        status: input.status,
        checksum: input.checksum,
      });
      if (error?.code === "23505") return "duplicate";
      if (error) throw error;
      return "inserted";
    },
    async getOrderByReference(reference) {
      const { data } = await admin
        .from("orders")
        .select("id, reference, amount_cop, status, group_id, payment_link")
        .eq("reference", reference)
        .maybeSingle();
      if (!data) return null;
      return mapOrder(data);
    },
    async getOrderByPaymentLink(paymentLink) {
      const { data } = await admin
        .from("orders")
        .select("id, reference, amount_cop, status, group_id, payment_link")
        .eq("payment_link", paymentLink)
        .maybeSingle();
      if (!data) return null;
      return mapOrder(data);
    },
    async markPaid(input) {
      const { data, error } = await admin.rpc("mark_order_paid", {
        p_order_id: input.orderId,
        p_provider_tx_id: input.providerTxId,
        p_amount_in_cents: input.amountInCents,
        p_raw_event_id: input.rawEventId,
      });
      if (error) throw error;
      return (data as string) ?? "paid";
    },
    async markFailed(orderId) {
      const { error } = await admin.rpc("mark_order_failed", { p_order_id: orderId });
      if (error) throw error;
    },
    async markRefunded(orderId) {
      const { error } = await admin.rpc("mark_order_refunded", { p_order_id: orderId });
      if (error) throw error;
    },
    async markReview(orderId) {
      const { error } = await admin.rpc("mark_order_review", { p_order_id: orderId });
      if (error) throw error;
    },
    async hasPaymentSucceeded(orderId) {
      const { data } = await admin
        .from("event_logs")
        .select("id")
        .eq("type", "payment_succeeded")
        .contains("payload_min", { order_id: orderId })
        .limit(1)
        .maybeSingle();
      return Boolean(data);
    },
    async recordPaymentSucceeded(orderId) {
      await admin.from("event_logs").insert({
        type: "payment_succeeded",
        payload_min: { order_id: orderId },
      });
    },
    async logEvent(input) {
      await admin.from("event_logs").insert({
        type: input.type,
        payload_min: input.payload as Json,
      });
    },
  };
}
