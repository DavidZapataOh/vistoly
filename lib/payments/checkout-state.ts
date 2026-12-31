import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { listPendingCheckoutTravelers } from "@/lib/ds160/service";
import { isWithinBusinessDays } from "@/lib/payments/business-days";
import { quoteMembersForGroup } from "@/lib/payments/group-members";
import { amountDueNowCop, buildGroupQuote } from "@/lib/payments/orders";

type AdminClient = SupabaseClient<Database>;

export type PendingTraveler = { travelerId: string; status: string };

async function latestPaidDs160Order(admin: AdminClient, groupId: string) {
  const { data } = await admin
    .from("orders")
    .select("id, status, kind, created_at, group_id")
    .eq("group_id", groupId)
    .eq("kind", "ds160")
    .order("created_at", { ascending: false });
  return (data ?? []).find((order) => order.status === "pagado") ?? null;
}

async function paidAtForOrder(admin: AdminClient, orderId: string, fallback: string): Promise<Date> {
  const { data } = await admin
    .from("payments")
    .select("created_at, status")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return new Date(data?.created_at ?? fallback);
}

async function groupHasFinalPdf(admin: AdminClient, groupId: string): Promise<boolean> {
  const { data: applications } = await admin
    .from("applications")
    .select("id, ds160_progress")
    .eq("group_id", groupId);
  for (const application of applications ?? []) {
    const progress = application.ds160_progress;
    if (
      progress &&
      typeof progress === "object" &&
      !Array.isArray(progress) &&
      typeof (progress as { ds160_final_generated_at?: unknown }).ds160_final_generated_at === "string"
    ) {
      return true;
    }
    const { data: event } = await admin
      .from("event_logs")
      .select("id")
      .eq("application_id", application.id)
      .eq("type", "ds160_final_generated")
      .limit(1)
      .maybeSingle();
    if (event) return true;
  }
  return false;
}

export async function loadCheckoutState(admin: AdminClient, userId: string, groupId?: string) {
  let resolvedGroupId = groupId ?? "";
  if (!resolvedGroupId) {
    const { data: group } = await admin
      .from("travel_groups")
      .select("id")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    resolvedGroupId = group?.id ?? "";
  }
  if (!resolvedGroupId) {
    return {
      groupId: null,
      ready: false,
      pendingTravelers: [] as PendingTraveler[],
      paid: false,
      withdrawalEligible: false,
      withdrawalReason: "no_group" as const,
    };
  }

  const { data: group } = await admin
    .from("travel_groups")
    .select("id, owner_id")
    .eq("id", resolvedGroupId)
    .maybeSingle();
  if (!group || group.owner_id !== userId) {
    return null;
  }

  const { data: members } = await admin
    .from("group_members")
    .select("traveler_id, role")
    .eq("group_id", resolvedGroupId);
  const people = Math.max(1, members?.length ?? 1);
  const pendingTravelers =
    members && members.length > 0 ? await listPendingCheckoutTravelers(admin, resolvedGroupId, userId) : [];
  const paidOrder = await latestPaidDs160Order(admin, resolvedGroupId);
  const pdfGenerated = await groupHasFinalPdf(admin, resolvedGroupId);
  let withdrawalEligible = false;
  let withdrawalReason: "ok" | "not_paid" | "pdf_generated" | "window_expired" | "no_group" = "not_paid";

  if (paidOrder) {
    const paidAt = await paidAtForOrder(admin, paidOrder.id, paidOrder.created_at);
    if (pdfGenerated) {
      withdrawalReason = "pdf_generated";
    } else if (!isWithinBusinessDays(paidAt, new Date(), 5)) {
      withdrawalReason = "window_expired";
    } else {
      withdrawalEligible = true;
      withdrawalReason = "ok";
    }
  }

  const quoteMembers = await quoteMembersForGroup(admin, resolvedGroupId);
  const quote = buildGroupQuote({
    groupId: resolvedGroupId,
    members: quoteMembers.length > 0 ? quoteMembers : Array.from({ length: people }, () => ({ isSecondAttempt: false })),
  });
  return {
    groupId: resolvedGroupId,
    ready: pendingTravelers.length === 0 && Boolean(members && members.length > 0),
    pendingTravelers,
    paid: Boolean(paidOrder),
    paidOrderId: paidOrder?.id ?? null,
    withdrawalEligible,
    withdrawalReason,
    quote,
    amountDueNowCop: amountDueNowCop(quote, "ds160"),
    freeSecondAttempt: quote.serviceTotalCop === 0 && quote.secondAttempt,
  };
}

export async function requestWithdrawal(admin: AdminClient, userId: string) {
  const state = await loadCheckoutState(admin, userId);
  if (!state || !state.groupId) {
    return { ok: false as const, status: 404, error: "Grupo no encontrado" };
  }
  if (!state.paid || !state.paidOrderId) {
    return { ok: false as const, status: 409, error: "withdrawal_unavailable", reason: "not_paid" };
  }
  if (!state.withdrawalEligible) {
    return {
      ok: false as const,
      status: 409,
      error: "withdrawal_unavailable",
      reason: state.withdrawalReason,
    };
  }

  const { data: application } = await admin
    .from("applications")
    .select("id")
    .eq("group_id", state.groupId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  await admin.from("event_logs").insert({
    application_id: application?.id ?? null,
    type: "withdrawal_requested",
    payload_min: {
      order_id: state.paidOrderId,
      group_id: state.groupId,
      requested_at: new Date().toISOString(),
    },
  });

  await admin.from("orders").update({ status: "revision" }).eq("id", state.paidOrderId);

  // Bold payment-link API documents create and status only. There is no refund
  // endpoint for links, so the order stays in revision for an operator refund.
  const requestedAt = new Date();
  const refundDueAt = new Date(requestedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
  const { data: profile } = await admin.from("profiles").select("email").eq("id", userId).maybeSingle();
  try {
    const { notifyRetraction } = await import("@/lib/payments/retraction-notify");
    await notifyRetraction({
      customerEmail: profile?.email ?? null,
      orderId: state.paidOrderId,
      groupId: state.groupId,
      requestedAt,
      refundDueAt,
    });
  } catch {
    // The retraction itself is already recorded. A mail failure must not reopen access.
  }

  await admin.from("event_logs").insert({
    application_id: application?.id ?? null,
    type: "withdrawal_refund_due",
    payload_min: {
      order_id: state.paidOrderId,
      group_id: state.groupId,
      refund_due_at: refundDueAt.toISOString(),
      bold_refund_api: false,
    },
  });

  return { ok: true as const, status: "revision" as const, orderId: state.paidOrderId };
}
