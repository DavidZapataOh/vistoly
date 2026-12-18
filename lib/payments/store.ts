import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PaymentStore } from "./process-event";

export function createSupabasePaymentStore(): PaymentStore {
  const admin = createAdminClient();

  return {
    async insertEvent(input) {
      const { error } = await admin.from("payment_events").insert({
        wompi_tx_id: input.wompiTxId,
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
        .select("id, reference, amount_cop, status, group_id")
        .eq("reference", reference)
        .maybeSingle();
      if (!data) return null;
      return {
        id: data.id,
        reference: data.reference,
        amountCop: data.amount_cop,
        status: data.status,
        groupId: data.group_id,
      };
    },
    async markPaid(input) {
      const { data, error } = await admin.rpc("mark_order_paid", {
        p_order_id: input.orderId,
        p_wompi_tx_id: input.wompiTxId,
        p_amount_in_cents: input.amountInCents,
        p_raw_event_id: input.rawEventId,
      });
      if (error) throw error;
      return (data as string) ?? "paid";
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
  };
}
