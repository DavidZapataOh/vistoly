import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { appendRadarEvent } from "@/lib/ais-radar/events";
import { readCurrentAppointmentDate, submitPendingReschedule } from "@/lib/ais-radar/engine";
import { createAisTransport, type AisTransport } from "@/lib/ais-radar/transport";
import { sendWhatsAppInteractiveButtons } from "@/lib/messaging/whatsapp";
import { findPendingRadarOrder } from "@/lib/ais-radar/pending-order";
import { decryptOwnerPhone } from "@/lib/ais-radar/vault";
import { RADAR_GROUP_COP } from "@/lib/payments/types";
import {
  assertBoldRuntimeConfig,
  BoldConfigError,
  boldSimulationEnabled,
  createPaymentLink,
} from "@/lib/payments/bold";

type AdminClient = SupabaseClient<Database>;

export type RadarChargeResult =
  | { status: "resumed"; reason: "slot_vanished" | "not_earlier" }
  | { status: "already_paid"; orderId?: string }
  | {
      status: "charge_created";
      orderId: string;
      reference: string;
      amountCop: number;
      checkoutUrl: string;
      paymentLink: string;
    }
  | { status: "error"; reason: string };

type RadarOrderRpc = {
  status: "already_paid" | "pending" | "created";
  order_id?: string;
  reference?: string;
  amount_cop?: number;
  people_count?: number;
};

function newRadarReference(): string {
  return `radar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function checkoutUrlForExistingLink(orderId: string, reference: string, paymentLink: string): string {
  if (boldSimulationEnabled() || paymentLink.startsWith("LNK_SANDBOX_")) {
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3100").replace(/\/$/, "");
    const url = new URL("/checkout/sandbox", `${base}/`);
    url.searchParams.set("order", orderId);
    url.searchParams.set("ref", reference);
    return url.toString();
  }
  return `https://checkout.bold.co/${paymentLink}`;
}

async function getOrCreateRadarLink(
  admin: AdminClient,
  order: { orderId: string; reference: string; people: number },
): Promise<{ paymentLink: string; url: string }> {
  const { data: existing } = await admin
    .from("orders")
    .select("id, payment_link, reference")
    .eq("id", order.orderId)
    .maybeSingle();
  const reusedLink = typeof existing?.payment_link === "string" ? existing.payment_link.trim() : "";
  if (reusedLink) {
    return {
      paymentLink: reusedLink,
      url: checkoutUrlForExistingLink(order.orderId, existing?.reference ?? order.reference, reusedLink),
    };
  }
  const link = await createPaymentLink({
    amountCop: RADAR_GROUP_COP,
    reference: order.reference,
    people: order.people,
    orderId: order.orderId,
  });
  const { error } = await admin
    .from("orders")
    .update({ payment_link: link.paymentLink, provider: "bold" })
    .eq("id", order.orderId);
  if (error) throw new Error("radar payment link could not be saved");
  return link;
}

/** Opens the charge created by a verified reschedule. It never creates a new order. */
export async function openRadarPayment(
  admin: AdminClient,
  userId: string,
): Promise<{ ok: true; checkoutUrl: string } | { ok: false; status: number; error: string }> {
  const { data: group } = await admin
    .from("travel_groups")
    .select("id, owner_id, radar_paid_at")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!group) return { ok: false, status: 404, error: "Grupo no encontrado" };
  if (group.radar_paid_at) return { ok: false, status: 409, error: "Este grupo ya pagó el radar." };
  const order = await findPendingRadarOrder(admin, group.id);
  if (!order) return { ok: false, status: 409, error: "No hay un cobro pendiente del radar." };
  assertBoldRuntimeConfig();
  const link = await getOrCreateRadarLink(admin, {
    orderId: order.id,
    reference: order.reference,
    people: order.people_count,
  });
  return { ok: true, checkoutUrl: link.url };
}

async function peopleCountForGroup(admin: AdminClient, groupId: string): Promise<number> {
  const { data } = await admin.from("group_members").select("traveler_id").eq("group_id", groupId);
  const count = data?.length ?? 1;
  return Math.min(6, Math.max(1, count));
}

async function resumeRadar(
  admin: AdminClient,
  subscriptionId: string,
  previousDate: string,
  reason: "slot_vanished" | "not_earlier",
): Promise<RadarChargeResult> {
  await admin
    .from("radar_subscriptions")
    .update({
      status: "active",
      pending_slot_date: null,
      pending_slot_time: null,
      pending_asc_date: null,
      pending_asc_time: null,
      pending_expires_at: null,
      current_appointment_date: previousDate,
      updated_at: new Date().toISOString(),
    })
    .eq("id", subscriptionId);
  await appendRadarEvent(admin, subscriptionId, "reschedule_failed", { reason });
  return { status: "resumed", reason };
}

export async function verifyAndChargeRadarReschedule(input: {
  admin: AdminClient;
  subscriptionId: string;
  transport?: AisTransport;
}): Promise<RadarChargeResult> {
  const transport = input.transport ?? createAisTransport();
  const { data: sub } = await input.admin
    .from("radar_subscriptions")
    .select("*")
    .eq("id", input.subscriptionId)
    .maybeSingle();
  if (!sub) return { status: "error", reason: "subscription_not_found" };
  if (sub.status === "revoked") return { status: "error", reason: "revoked" };

  const previousDate = sub.current_appointment_date;
  const pendingDate = sub.pending_slot_date;

  try {
    if (!pendingDate || !sub.pending_slot_time) {
      return resumeRadar(input.admin, sub.id, previousDate, "slot_vanished");
    }
    await submitPendingReschedule(input.admin, sub, transport);
  } catch {
    return resumeRadar(input.admin, sub.id, previousDate, "slot_vanished");
  }

  let verifiedDate: string;
  try {
    verifiedDate = await readCurrentAppointmentDate(input.admin, sub, transport);
  } catch {
    return resumeRadar(input.admin, sub.id, previousDate, "slot_vanished");
  }

  if (!verifiedDate || !pendingDate || verifiedDate !== pendingDate || verifiedDate >= previousDate) {
    const reason = !verifiedDate || verifiedDate !== pendingDate ? "slot_vanished" : "not_earlier";
    return resumeRadar(input.admin, sub.id, verifiedDate || previousDate, reason);
  }

  await appendRadarEvent(input.admin, sub.id, "reschedule_verified", {
    previous_date: previousDate,
    new_date: verifiedDate,
  });

  const people = await peopleCountForGroup(input.admin, sub.group_id);
  const { data: rpcData, error: rpcError } = await input.admin.rpc("create_or_get_radar_order", {
    p_group_id: sub.group_id,
    p_people_count: people,
    p_reference: newRadarReference(),
  });
  if (rpcError) return { status: "error", reason: "order_failed" };

  const order = rpcData as RadarOrderRpc;
  if (order.status === "already_paid") {
    await input.admin
      .from("radar_subscriptions")
      .update({
        status: "rescheduled",
        current_appointment_date: verifiedDate,
        last_verified_date: verifiedDate,
        pending_slot_date: null,
        pending_slot_time: null,
        pending_asc_date: null,
        pending_asc_time: null,
        pending_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id);
    await appendRadarEvent(input.admin, sub.id, "charge_skipped_already_paid", {
      new_date: verifiedDate,
    });
    return { status: "already_paid", orderId: order.order_id };
  }

  const orderId = order.order_id;
  const reference = order.reference;
  if (!orderId || !reference) return { status: "error", reason: "order_incomplete" };

  try {
    assertBoldRuntimeConfig();
  } catch (error) {
    if (error instanceof BoldConfigError) {
      return { status: "error", reason: "bold_unconfigured" };
    }
    throw error;
  }

  const link = await getOrCreateRadarLink(input.admin, { orderId, reference, people });

  await input.admin
    .from("radar_subscriptions")
    .update({
      status: "rescheduled",
      current_appointment_date: verifiedDate,
      last_verified_date: verifiedDate,
      pending_slot_date: null,
      pending_slot_time: null,
      pending_asc_date: null,
      pending_asc_time: null,
      pending_expires_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sub.id);

  await appendRadarEvent(input.admin, sub.id, "charge_created", {
    order_id: orderId,
    amount_cop: RADAR_GROUP_COP,
    new_date: verifiedDate,
  });

  const { data: profile } = await input.admin
    .from("profiles")
    .select("email, phone_enc")
    .eq("id", sub.owner_id)
    .maybeSingle();

  await sendWhatsAppInteractiveButtons({
    admin: input.admin,
    userId: sub.owner_id,
    email: profile?.email ?? null,
    phone: await decryptOwnerPhone(input.admin, sub.owner_id, profile?.phone_enc),
    templateKey: "radar_charge_link",
    subject: "Cita reprogramada: cobro único del radar",
    text: [
      `Verificamos en AIS que tu cita quedó el ${verifiedDate}, antes del ${previousDate}.`,
      `El adelantamiento del grupo se cobra una sola vez: COP ${RADAR_GROUP_COP.toLocaleString("es-CO")}.`,
      `Paga aquí: ${link.url}`,
      "La tasa consular USD 185 se paga aparte, directo a la Embajada.",
      "Nadie puede garantizar una visa.",
    ].join(" "),
  });

  return {
    status: "charge_created",
    orderId,
    reference,
    amountCop: RADAR_GROUP_COP,
    checkoutUrl: link.url,
    paymentLink: link.paymentLink,
  };
}
