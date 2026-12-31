import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { hashPhone, normalizePhoneE164 } from "@/lib/messaging/whatsapp";
import { hashIp } from "@/lib/vault/consent";
import { appendRadarEvent } from "./events";
import { findPendingRadarOrder } from "./pending-order";
import { hasActiveRadarMandate, RADAR_MANDATE_VERSION } from "./mandate";
import {
  BOGOTA_ASC_FACILITY_ID,
  BOGOTA_CONSULATE_FACILITY_ID,
  COUNTRY_CODE,
  isIsoDate,
  isRadarMode,
  type RadarMode,
  type RadarSafeSubscription,
  type RadarTimelineEvent,
} from "./types";
import { encryptRadarSecret, ownerDek } from "./vault";

type AdminClient = SupabaseClient<Database>;

const SAFE_COLUMNS =
  "id, group_id, owner_id, status, mode, country_code, consulate_facility_id, asc_facility_id, needs_asc, schedule_id, current_appointment_date, target_min_date, target_max_date, checks_last_24h, logins_last_24h, consecutive_empty_count, last_checked_at, next_check_at, cooldown_until, last_verified_date, pending_slot_date, pending_slot_time, pending_asc_date, pending_asc_time, pending_expires_at, mandate_consent_id, created_at, updated_at";

type SafeRow = {
  id: string;
  group_id: string;
  owner_id: string;
  status: RadarSafeSubscription["status"];
  mode: RadarSafeSubscription["mode"];
  country_code: string;
  consulate_facility_id: number;
  asc_facility_id: number;
  needs_asc: boolean;
  schedule_id: string;
  current_appointment_date: string;
  target_min_date: string;
  target_max_date: string;
  checks_last_24h: number;
  logins_last_24h: number;
  consecutive_empty_count: number;
  last_checked_at: string | null;
  next_check_at: string | null;
  cooldown_until: string | null;
  last_verified_date: string | null;
  pending_slot_date: string | null;
  pending_slot_time: string | null;
  pending_asc_date: string | null;
  pending_asc_time: string | null;
  pending_expires_at: string | null;
  mandate_consent_id: string | null;
  created_at: string;
  updated_at: string;
};

export function toSafeSubscription(row: SafeRow): RadarSafeSubscription {
  return {
    id: row.id,
    groupId: row.group_id,
    status: row.status,
    mode: row.mode,
    countryCode: row.country_code,
    consulateFacilityId: row.consulate_facility_id,
    ascFacilityId: row.asc_facility_id,
    needsAsc: row.needs_asc,
    scheduleId: row.schedule_id,
    currentAppointmentDate: row.current_appointment_date,
    targetMinDate: row.target_min_date,
    targetMaxDate: row.target_max_date,
    checksLast24h: row.checks_last_24h,
    loginsLast24h: row.logins_last_24h,
    consecutiveEmptyCount: row.consecutive_empty_count,
    lastCheckedAt: row.last_checked_at,
    nextCheckAt: row.next_check_at,
    cooldownUntil: row.cooldown_until,
    lastVerifiedDate: row.last_verified_date,
    pendingSlotDate: row.pending_slot_date,
    pendingSlotTime: row.pending_slot_time,
    pendingAscDate: row.pending_asc_date,
    pendingAscTime: row.pending_asc_time,
    pendingExpiresAt: row.pending_expires_at,
    mandateConsentId: row.mandate_consent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function ownerGroup(admin: AdminClient, userId: string, groupId?: string) {
  if (groupId) {
    const { data } = await admin.from("travel_groups").select("id, owner_id, radar_paid_at").eq("id", groupId).maybeSingle();
    if (!data || data.owner_id !== userId) return null;
    return data;
  }
  const { data } = await admin
    .from("travel_groups")
    .select("id, owner_id, radar_paid_at")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data;
}

export async function loadRadarState(admin: AdminClient, userId: string) {
  const group = await ownerGroup(admin, userId);
  if (!group) {
    return {
      groupId: null,
      radarPaidAt: null,
      subscription: null,
      events: [] as RadarTimelineEvent[],
      previousAppointmentDate: null as string | null,
      pendingPayment: null as { amountCop: number } | null,
      mandateActive: false,
      hasWhatsAppPhone: false,
    };
  }
  const { data: sub } = await admin
    .from("radar_subscriptions")
    .select(SAFE_COLUMNS)
    .eq("group_id", group.id)
    .eq("owner_id", userId)
    .maybeSingle();

  const events: RadarTimelineEvent[] = [];
  if (sub) {
    const { data: rows } = await admin
      .from("radar_events")
      .select("id, event_type, payload, created_at")
      .eq("subscription_id", (sub as SafeRow).id)
      .order("created_at", { ascending: true });
    for (const row of rows ?? []) {
      events.push({
        id: row.id,
        eventType: row.event_type,
        payload: (row.payload ?? {}) as Record<string, unknown>,
        createdAt: row.created_at,
      });
    }
  }

  // A verified reschedule overwrites current_appointment_date, so the earlier date only survives in its event.
  const previousDate = events.findLast((event) => event.eventType === "reschedule_verified")?.payload.previous_date;
  const pendingOrder = group.radar_paid_at ? null : await findPendingRadarOrder(admin, group.id);

  const { data: profile } = await admin.from("profiles").select("phone_hash").eq("id", userId).maybeSingle();

  return {
    groupId: group.id,
    radarPaidAt: group.radar_paid_at,
    subscription: sub ? toSafeSubscription(sub as unknown as SafeRow) : null,
    events,
    previousAppointmentDate: typeof previousDate === "string" ? previousDate : null,
    pendingPayment: pendingOrder ? { amountCop: pendingOrder.amount_cop } : null,
    mandateActive: await hasActiveRadarMandate(admin, userId),
    hasWhatsAppPhone: Boolean(profile?.phone_hash),
  };
}

async function saveOwnerWhatsAppPhone(
  admin: AdminClient,
  userId: string,
  raw: unknown,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (raw === undefined || raw === null || raw === "") return { ok: true };
  if (typeof raw !== "string") {
    return { ok: false, status: 400, error: "El número de WhatsApp no es válido." };
  }
  const normalized = normalizePhoneE164(raw);
  if (!normalized) {
    return {
      ok: false,
      status: 400,
      error: "El número de WhatsApp debe ser un celular colombiano, por ejemplo +57 300 123 4567.",
    };
  }
  const dek = await ownerDek(admin, userId);
  const { error } = await admin
    .from("profiles")
    .update({
      phone_enc: encryptRadarSecret(normalized, dek),
      phone_hash: hashPhone(normalized),
    })
    .eq("id", userId);
  if (error) {
    return { ok: false, status: 409, error: "Ese número de WhatsApp ya está asociado a otra cuenta." };
  }
  return { ok: true };
}

export type ActivateRadarInput = {
  mandateAccepted: unknown;
  aisEmail?: unknown;
  aisPassword?: unknown;
  scheduleId?: unknown;
  currentAppointmentDate?: unknown;
  targetMinDate?: unknown;
  targetMaxDate?: unknown;
  needsAsc?: unknown;
  mode?: unknown;
  groupId?: unknown;
  whatsappPhone?: unknown;
};

export async function activateRadar(
  admin: AdminClient,
  userId: string,
  input: ActivateRadarInput,
  ip: string | null,
): Promise<{ ok: true; subscription: RadarSafeSubscription } | { ok: false; status: number; error: string }> {
  if (input.mandateAccepted !== true) {
    return { ok: false, status: 400, error: "Debes aceptar el mandato de forma explícita antes de guardar las credenciales AIS." };
  }
  const email = typeof input.aisEmail === "string" ? input.aisEmail.trim() : "";
  const password = typeof input.aisPassword === "string" ? input.aisPassword : "";
  const scheduleId = typeof input.scheduleId === "string" ? input.scheduleId.trim() : "";
  if (!email || !password || !scheduleId) {
    return { ok: false, status: 400, error: "Faltan el correo AIS, la contraseña o el número de programación." };
  }
  if (!isIsoDate(input.currentAppointmentDate) || !isIsoDate(input.targetMinDate) || !isIsoDate(input.targetMaxDate)) {
    return { ok: false, status: 400, error: "Las fechas deben usar el formato AAAA-MM-DD." };
  }
  if (input.targetMinDate > input.targetMaxDate) {
    return { ok: false, status: 400, error: "El rango de fechas no es válido." };
  }
  const mode: RadarMode = isRadarMode(input.mode) ? input.mode : "alert_only";
  const group = await ownerGroup(admin, userId, typeof input.groupId === "string" ? input.groupId : undefined);
  if (!group) return { ok: false, status: 404, error: "Grupo no encontrado" };

  const phoneSaved = await saveOwnerWhatsAppPhone(admin, userId, input.whatsappPhone);
  if (!phoneSaved.ok) return phoneSaved;

  const { data: consent, error: consentError } = await admin
    .from("consent_logs")
    .insert({
      subject_id: userId,
      purpose: "radar_mandato",
      channel: "web",
      text_version: RADAR_MANDATE_VERSION,
      granted: true,
      ip_hash: hashIp(ip),
      hash: "pending",
    })
    .select("id")
    .single();
  if (consentError || !consent) {
    return { ok: false, status: 500, error: "No se pudo registrar el mandato." };
  }

  const dek = await ownerDek(admin, userId);
  const now = new Date().toISOString();
  const credentials = {
    status: "active" as const,
    mode,
    country_code: COUNTRY_CODE,
    consulate_facility_id: BOGOTA_CONSULATE_FACILITY_ID,
    asc_facility_id: BOGOTA_ASC_FACILITY_ID,
    needs_asc: input.needsAsc !== false,
    schedule_id: scheduleId,
    current_appointment_date: input.currentAppointmentDate,
    target_min_date: input.targetMinDate,
    target_max_date: input.targetMaxDate,
    ais_email_enc: encryptRadarSecret(email, dek),
    ais_password_enc: encryptRadarSecret(password, dek),
    ais_session_enc: null,
    mandate_consent_id: consent.id,
    next_check_at: now,
    updated_at: now,
  };

  const { data: existing } = await admin
    .from("radar_subscriptions")
    .select("id")
    .eq("group_id", group.id)
    .maybeSingle();

  let subscriptionId = existing?.id;
  if (existing) {
    const { error } = await admin.from("radar_subscriptions").update(credentials).eq("id", existing.id);
    if (error) return { ok: false, status: 500, error: "No se pudo actualizar el radar." };
  } else {
    const { data, error } = await admin
      .from("radar_subscriptions")
      .insert({ ...credentials, group_id: group.id, owner_id: userId })
      .select("id")
      .single();
    if (error || !data) return { ok: false, status: 500, error: "No se pudo activar el radar." };
    subscriptionId = data.id;
  }

  await appendRadarEvent(admin, subscriptionId!, "mandate_granted", { version: RADAR_MANDATE_VERSION });

  const { data: saved } = await admin
    .from("radar_subscriptions")
    .select(SAFE_COLUMNS)
    .eq("id", subscriptionId!)
    .single();
  if (!saved) return { ok: false, status: 500, error: "No se pudo leer el radar." };
  return { ok: true, subscription: toSafeSubscription(saved as unknown as SafeRow) };
}

export async function patchRadar(
  admin: AdminClient,
  userId: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; subscription: RadarSafeSubscription } | { ok: false; status: number; error: string }> {
  const { data: sub } = await admin
    .from("radar_subscriptions")
    .select("id, owner_id, status")
    .eq("owner_id", userId)
    .maybeSingle();
  if (!sub) return { ok: false, status: 404, error: "Radar no encontrado" };
  if (sub.status === "revoked") return { ok: false, status: 409, error: "El mandato ya fue revocado." };

  const update: Database["public"]["Tables"]["radar_subscriptions"]["Update"] = {
    updated_at: new Date().toISOString(),
  };

  if (body.action === "pause") {
    update.status = "paused";
    await appendRadarEvent(admin, sub.id, "paused", { source: "owner" });
  } else if (body.action === "resume" || body.action === "retry") {
    if (!(await hasActiveRadarMandate(admin, userId))) {
      return { ok: false, status: 403, error: "El mandato del radar no está activo." };
    }
    update.status = "active";
    update.next_check_at = new Date().toISOString();
    update.cooldown_until = null;
  }

  if (isIsoDate(body.targetMinDate)) update.target_min_date = body.targetMinDate;
  if (isIsoDate(body.targetMaxDate)) update.target_max_date = body.targetMaxDate;
  if (isRadarMode(body.mode)) update.mode = body.mode;
  if (typeof body.needsAsc === "boolean") update.needs_asc = body.needsAsc;
  if ("whatsappPhone" in body) {
    const phoneSaved = await saveOwnerWhatsAppPhone(admin, userId, body.whatsappPhone);
    if (!phoneSaved.ok) return phoneSaved;
  }

  const { error } = await admin.from("radar_subscriptions").update(update).eq("id", sub.id);
  if (error) return { ok: false, status: 500, error: "No se pudo actualizar el radar." };

  const { data: saved } = await admin.from("radar_subscriptions").select(SAFE_COLUMNS).eq("id", sub.id).single();
  if (!saved) return { ok: false, status: 500, error: "No se pudo leer el radar." };
  return { ok: true, subscription: toSafeSubscription(saved as unknown as SafeRow) };
}

export async function revokeRadar(
  admin: AdminClient,
  userId: string,
  ip: string | null,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data: sub } = await admin
    .from("radar_subscriptions")
    .select("id, owner_id")
    .eq("owner_id", userId)
    .maybeSingle();
  if (!sub) return { ok: false, status: 404, error: "Radar no encontrado" };

  await admin.from("consent_logs").insert({
    subject_id: userId,
    purpose: "radar_mandato",
    channel: "web",
    text_version: RADAR_MANDATE_VERSION,
    granted: false,
    ip_hash: hashIp(ip),
    hash: "pending",
  });

  const { error } = await admin
    .from("radar_subscriptions")
    .update({
      status: "revoked",
      ais_email_enc: null,
      ais_password_enc: null,
      ais_session_enc: null,
      pending_slot_date: null,
      pending_slot_time: null,
      pending_asc_date: null,
      pending_asc_time: null,
      pending_expires_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sub.id);
  if (error) return { ok: false, status: 500, error: "No se pudieron borrar las credenciales." };

  await appendRadarEvent(admin, sub.id, "revoked", { credentials_cleared: true });
  return { ok: true };
}

export async function confirmRadarSlot(
  admin: AdminClient,
  userId: string,
  action: "confirm_slot" | "keep_current" | "pause_radar",
) {
  const { data: sub } = await admin
    .from("radar_subscriptions")
    .select("id, owner_id, status, pending_expires_at")
    .eq("owner_id", userId)
    .maybeSingle();
  if (!sub) return { ok: false as const, status: 404, error: "Radar no encontrado" };

  if (action === "pause_radar") {
    await admin
      .from("radar_subscriptions")
      .update({ status: "paused", updated_at: new Date().toISOString() })
      .eq("id", sub.id);
    await appendRadarEvent(admin, sub.id, "paused", { source: "confirm" });
    return { ok: true as const, result: { status: "paused" } };
  }

  const now = new Date();
  const expired = !sub.pending_expires_at || new Date(sub.pending_expires_at) <= now;
  if (sub.status !== "awaiting_confirmation") {
    return {
      ok: false as const,
      status: 409,
      error: "No hay un cupo pendiente de confirmación.",
    };
  }
  if (expired) {
    await admin
      .from("radar_subscriptions")
      .update({
        status: "active",
        pending_slot_date: null,
        pending_slot_time: null,
        pending_asc_date: null,
        pending_asc_time: null,
        pending_expires_at: null,
        next_check_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
    await appendRadarEvent(admin, sub.id, "confirmation_declined", { reason: "pending_expired" });
    return {
      ok: false as const,
      status: 410,
      error: "El cupo pendiente expiró. El radar volvió a vigilar.",
    };
  }

  if (action === "keep_current") {
    await admin
      .from("radar_subscriptions")
      .update({
        status: "active",
        pending_slot_date: null,
        pending_slot_time: null,
        pending_asc_date: null,
        pending_asc_time: null,
        pending_expires_at: null,
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
    await appendRadarEvent(admin, sub.id, "confirmation_declined", {});
    return { ok: true as const, result: { status: "kept" } };
  }

  await appendRadarEvent(admin, sub.id, "confirmation_accepted", { source: "owner" });
  const { verifyAndChargeRadarReschedule } = await import("@/lib/payments/radar-charge");
  const result = await verifyAndChargeRadarReschedule({ admin, subscriptionId: sub.id });
  return { ok: true as const, result };
}
