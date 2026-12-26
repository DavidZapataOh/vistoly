import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { sendWhatsAppInteractiveButtons, readOwnerPhone } from "@/lib/messaging/whatsapp";
import { appendRadarEvent } from "./events";
import {
  datesInRange,
  parseAppointmentForm,
  parseConfirmedAppointment,
  parseDaysJson,
  parseTimesJson,
} from "./parser";
import {
  checkBudget,
  computeNextCheckAt,
  evaluateEmptyStreak,
  isFleetCircuitBreakerOpen,
  isWithinPollingWindow,
  shouldResetDailyCounters,
} from "./policy";
import { createAisTransport, type AisTransport } from "./transport";
import {
  AisParserError,
  BOGOTA_ASC_FACILITY_ID,
  BOGOTA_CONSULATE_FACILITY_ID,
  COUNTRY_CODE,
  type RadarSlot,
} from "./types";
import { decryptRadarSecret, encryptRadarSecret, ownerDek } from "./vault";

type AdminClient = SupabaseClient<Database>;

export type RadarTickResult = {
  subscriptionId: string;
  status: string;
  reason?: string;
};

type SubscriptionRow = Database["public"]["Tables"]["radar_subscriptions"]["Row"];

async function fleetCounts(admin: AdminClient): Promise<{ activeCount: number; cooldownCount: number }> {
  const { data } = await admin.from("radar_subscriptions").select("status");
  const rows = data ?? [];
  return {
    activeCount: rows.filter((row) => row.status === "active" || row.status === "awaiting_confirmation").length,
    cooldownCount: rows.filter((row) => row.status === "cooldown").length,
  };
}

async function ensureSession(
  admin: AdminClient,
  sub: SubscriptionRow,
  transport: AisTransport,
  dek: Buffer,
  now: Date,
): Promise<{ sessionCookie: string; loggedIn: boolean }> {
  const existing = decryptRadarSecret(sub.ais_session_enc, dek);
  if (existing) return { sessionCookie: existing, loggedIn: false };

  const email = decryptRadarSecret(sub.ais_email_enc, dek);
  const password = decryptRadarSecret(sub.ais_password_enc, dek);
  if (!email || !password) {
    throw new Error("AIS credentials are missing");
  }
  const login = await transport.login({ email, password, countryCode: sub.country_code || COUNTRY_CODE });
  await admin
    .from("radar_subscriptions")
    .update({
      ais_session_enc: encryptRadarSecret(login.sessionCookie, dek),
      logins_last_24h: sub.logins_last_24h + 1,
      updated_at: now.toISOString(),
    })
    .eq("id", sub.id);
  return { sessionCookie: login.sessionCookie, loggedIn: true };
}

async function findPairedSlot(
  transport: AisTransport,
  sub: SubscriptionRow,
  sessionCookie: string,
): Promise<RadarSlot | null> {
  const countryCode = sub.country_code || COUNTRY_CODE;
  const consulateDays = parseDaysJson(
    await transport.getDays({
      sessionCookie,
      scheduleId: sub.schedule_id,
      facilityId: sub.consulate_facility_id || BOGOTA_CONSULATE_FACILITY_ID,
      countryCode,
    }),
    "days/25",
  );
  const candidateDates = datesInRange(consulateDays, sub.target_min_date, sub.target_max_date).filter(
    (date) => date < sub.current_appointment_date,
  );
  if (candidateDates.length === 0) return null;

  let ascDates = new Set<string>();
  if (sub.needs_asc) {
    const ascDays = parseDaysJson(
      await transport.getDays({
        sessionCookie,
        scheduleId: sub.schedule_id,
        facilityId: sub.asc_facility_id || BOGOTA_ASC_FACILITY_ID,
        countryCode,
      }),
      "days/26",
    );
    ascDates = new Set(datesInRange(ascDays, sub.target_min_date, sub.target_max_date));
  }

  for (const date of candidateDates) {
    const consulateTimes = parseTimesJson(
      await transport.getTimes({
        sessionCookie,
        scheduleId: sub.schedule_id,
        facilityId: sub.consulate_facility_id || BOGOTA_CONSULATE_FACILITY_ID,
        date,
        countryCode,
      }),
      "times/25",
    );
    if (consulateTimes.bookableTimes.length === 0) continue;

    if (!sub.needs_asc) {
      return { date, time: consulateTimes.bookableTimes[0]!, ascDate: null, ascTime: null };
    }

    const pairedAsc = [...ascDates].filter((ascDate) => ascDate <= date).sort().at(-1);
    if (!pairedAsc) continue;
    const ascTimes = parseTimesJson(
      await transport.getTimes({
        sessionCookie,
        scheduleId: sub.schedule_id,
        facilityId: sub.asc_facility_id || BOGOTA_ASC_FACILITY_ID,
        date: pairedAsc,
        countryCode,
      }),
      "times/26",
    );
    if (ascTimes.bookableTimes.length === 0) continue;
    return {
      date,
      time: consulateTimes.bookableTimes[0]!,
      ascDate: pairedAsc,
      ascTime: ascTimes.bookableTimes[0]!,
    };
  }
  return null;
}

async function notifySlotFound(admin: AdminClient, sub: SubscriptionRow, slot: RadarSlot, now: Date) {
  const { data: profile } = await admin.from("profiles").select("email, phone_enc").eq("id", sub.owner_id).maybeSingle();
  const text = [
    `Encontramos un cupo el ${slot.date} a las ${slot.time} en la Embajada de Bogotá.`,
    slot.ascDate ? `CAS/ASC: ${slot.ascDate} ${slot.ascTime ?? ""}.` : "",
    `Tu cita actual es el ${sub.current_appointment_date}.`,
    "Confirma en tu cuenta de Vistoly si quieres reprogramar. Nadie puede garantizar una visa ni una fecha.",
    "La tasa consular USD 185 se paga aparte, directo a la Embajada.",
  ]
    .filter(Boolean)
    .join(" ");

  await sendWhatsAppInteractiveButtons({
    admin,
    userId: sub.owner_id,
    email: profile?.email ?? null,
    phone: readOwnerPhone(profile?.phone_enc),
    templateKey: "radar_slot_found",
    subject: "Hay un cupo de cita más cercano",
    text,
    now,
  });
}

export async function runRadarTick(
  admin: AdminClient,
  subscriptionId: string,
  options: { now?: Date; transport?: AisTransport; rng?: () => number } = {},
): Promise<RadarTickResult> {
  const now = options.now ?? new Date();
  const transport = options.transport ?? createAisTransport();
  const rng = options.rng ?? Math.random;

  const { data: sub } = await admin.from("radar_subscriptions").select("*").eq("id", subscriptionId).maybeSingle();
  if (!sub) return { subscriptionId, status: "missing", reason: "not_found" };
  if (sub.status === "revoked" || sub.status === "paused" || sub.status === "rescheduled") {
    return { subscriptionId, status: sub.status, reason: "inactive" };
  }
  if (sub.status === "awaiting_confirmation") {
    return { subscriptionId, status: sub.status, reason: "awaiting_confirmation" };
  }
  if (!isWithinPollingWindow(now)) {
    return { subscriptionId, status: sub.status, reason: "outside_window" };
  }
  if (sub.status === "cooldown" && sub.cooldown_until && new Date(sub.cooldown_until) > now) {
    return { subscriptionId, status: "cooldown", reason: "cooldown" };
  }

  let checks = sub.checks_last_24h;
  let logins = sub.logins_last_24h;
  if (shouldResetDailyCounters(sub.last_checked_at, now)) {
    checks = 0;
    logins = 0;
  }
  if (!checkBudget({ checks_last_24h: checks, logins_last_24h: logins })) {
    const next = computeNextCheckAt(now, false, rng);
    await admin
      .from("radar_subscriptions")
      .update({ next_check_at: next.toISOString(), updated_at: now.toISOString() })
      .eq("id", sub.id);
    return { subscriptionId, status: sub.status, reason: "budget" };
  }

  const fleet = await fleetCounts(admin);
  const fleetDegraded = isFleetCircuitBreakerOpen(fleet.activeCount, fleet.cooldownCount);
  if (fleetDegraded) {
    await appendRadarEvent(admin, sub.id, "circuit_breaker_engaged", fleet);
  }

  try {
    const dek = await ownerDek(admin, sub.owner_id);
    const session = await ensureSession(admin, { ...sub, checks_last_24h: checks, logins_last_24h: logins }, transport, dek, now);
    const slot = await findPairedSlot(transport, sub, session.sessionCookie);
    const nextCheck = computeNextCheckAt(now, fleetDegraded, rng);

    if (!slot) {
      const consecutive = sub.consecutive_empty_count + 1;
      const streak = evaluateEmptyStreak(consecutive);
      await admin
        .from("radar_subscriptions")
        .update({
          status: streak.cooldown ? "cooldown" : "active",
          consecutive_empty_count: consecutive,
          checks_last_24h: checks + 1,
          logins_last_24h: session.loggedIn ? logins + 1 : logins,
          last_checked_at: now.toISOString(),
          next_check_at: nextCheck.toISOString(),
          cooldown_until: streak.cooldown ? new Date(now.getTime() + streak.minutes * 60_000).toISOString() : null,
          updated_at: now.toISOString(),
        })
        .eq("id", sub.id);
      await appendRadarEvent(admin, sub.id, streak.cooldown ? "soft_ban_cooldown" : "check_empty", {
        consecutive_empty_count: consecutive,
      });
      return { subscriptionId, status: streak.cooldown ? "cooldown" : "active", reason: "empty" };
    }

    const pendingExpires = new Date(now.getTime() + 30 * 60_000).toISOString();
    await admin
      .from("radar_subscriptions")
      .update({
        status: "awaiting_confirmation",
        consecutive_empty_count: 0,
        checks_last_24h: checks + 1,
        logins_last_24h: session.loggedIn ? logins + 1 : logins,
        last_checked_at: now.toISOString(),
        next_check_at: nextCheck.toISOString(),
        pending_slot_date: slot.date,
        pending_slot_time: slot.time,
        pending_asc_date: slot.ascDate,
        pending_asc_time: slot.ascTime,
        pending_expires_at: pendingExpires,
        cooldown_until: null,
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
    await appendRadarEvent(admin, sub.id, "slot_found", slot);
    await notifySlotFound(admin, sub, slot, now);
    await appendRadarEvent(admin, sub.id, "confirmation_sent", { date: slot.date, time: slot.time });
    return { subscriptionId, status: "awaiting_confirmation", reason: "slot_found" };
  } catch (error) {
    const parser = error instanceof AisParserError;
    await admin
      .from("radar_subscriptions")
      .update({
        status: "error",
        last_checked_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
    await appendRadarEvent(admin, sub.id, "parser_error", {
      message: error instanceof Error ? error.message : "unknown",
      parser,
    });
    return { subscriptionId, status: "error", reason: parser ? "parser_error" : "tick_failed" };
  }
}

export async function runDueRadarTicks(
  admin: AdminClient,
  options: { now?: Date; transport?: AisTransport; rng?: () => number } = {},
): Promise<{ processed: number; results: RadarTickResult[] }> {
  const now = options.now ?? new Date();
  const { data } = await admin.from("radar_subscriptions").select("id, status, next_check_at, cooldown_until");
  const due = (data ?? []).filter((row) => {
    if (row.status !== "active" && row.status !== "cooldown") return false;
    if (row.status === "cooldown" && row.cooldown_until && new Date(row.cooldown_until) > now) return false;
    if (row.next_check_at && new Date(row.next_check_at) > now) return false;
    return true;
  });

  const results: RadarTickResult[] = [];
  for (const row of due) {
    results.push(await runRadarTick(admin, row.id, options));
  }
  return { processed: results.length, results };
}

export async function readCurrentAppointmentDate(
  admin: AdminClient,
  sub: SubscriptionRow,
  transport: AisTransport,
): Promise<string> {
  const dek = await ownerDek(admin, sub.owner_id);
  const session = await ensureSession(admin, sub, transport, dek, new Date());
  const html = await transport.readConfirmedAppointment({
    sessionCookie: session.sessionCookie,
    scheduleId: sub.schedule_id,
    countryCode: sub.country_code,
  });
  return parseConfirmedAppointment(html).date;
}

export async function submitPendingReschedule(
  admin: AdminClient,
  sub: SubscriptionRow,
  transport: AisTransport,
): Promise<void> {
  if (!sub.pending_slot_date || !sub.pending_slot_time) {
    throw new Error("No pending slot");
  }
  const dek = await ownerDek(admin, sub.owner_id);
  const session = await ensureSession(admin, sub, transport, dek, new Date());
  const page = await transport.getAppointmentPage({
    sessionCookie: session.sessionCookie,
    scheduleId: sub.schedule_id,
    countryCode: sub.country_code,
  });
  const tokens = parseAppointmentForm(page);
  await transport.submitReschedule({
    sessionCookie: session.sessionCookie,
    scheduleId: sub.schedule_id,
    countryCode: sub.country_code,
    consulateDate: sub.pending_slot_date,
    consulateTime: sub.pending_slot_time,
    ascDate: sub.pending_asc_date,
    ascTime: sub.pending_asc_time,
    authenticityToken: tokens.authenticityToken,
    csrfToken: tokens.csrfToken,
  });
}
