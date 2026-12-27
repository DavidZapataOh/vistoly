import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import {
  formatColombianDate,
  formatColombianDateTime,
  sendWhatsAppTemplate,
} from "@/lib/messaging/whatsapp";
import { appendRadarEvent } from "./events";
import {
  datesInRange,
  parseAppointmentForm,
  parseConfirmedAppointment,
  parseDaysJson,
  parseTimesJson,
} from "./parser";
import {
  computeNextCheckAt,
  evaluateEmptyStreak,
  isFleetCircuitBreakerOpen,
  isWithinPollingWindow,
  nextPollingWindowStart,
  shouldResetDailyCounters,
  transientBackoffMinutes,
} from "./policy";
import { createAisTransport, type AisTransport } from "./transport";
import {
  AisAuthError,
  AisParserError,
  AisRateLimitError,
  AisSessionExpiredError,
  AisTransientError,
  BOGOTA_ASC_FACILITY_ID,
  BOGOTA_CONSULATE_FACILITY_ID,
  COUNTRY_CODE,
  type RadarSlot,
} from "./types";
import { decryptOwnerPhone, decryptRadarSecret, encryptRadarSecret, ownerDek } from "./vault";

type AdminClient = SupabaseClient<Database>;

export type RadarTickResult = {
  subscriptionId: string;
  status: string;
  reason?: string;
};

type SubscriptionRow = Database["public"]["Tables"]["radar_subscriptions"]["Row"];

async function fleetCounts(admin: AdminClient): Promise<{ activeCount: number; cooldownCount: number }> {
  const { data, error } = await admin.rpc("radar_fleet_counts");
  if (!error && data && typeof data === "object" && !Array.isArray(data)) {
    const counts = data as { active_count?: number; cooldown_count?: number };
    return {
      activeCount: Number(counts.active_count) || 0,
      cooldownCount: Number(counts.cooldown_count) || 0,
    };
  }

  const { fetchAllPages } = await import("@/lib/db/pagination");
  const rows = await fetchAllPages<{ status: string }>((from, to) =>
    admin.from("radar_subscriptions").select("status").range(from, to),
  );
  return {
    activeCount: rows.filter((row) => row.status === "active" || row.status === "awaiting_confirmation").length,
    cooldownCount: rows.filter((row) => row.status === "cooldown").length,
  };
}

class AisLoginBudgetError extends Error {
  constructor() {
    super("AIS login budget exhausted");
    this.name = "AisLoginBudgetError";
  }
}

function isHardAuthFailure(error: unknown): boolean {
  if (error instanceof AisSessionExpiredError) return false;
  if (error instanceof AisAuthError) return true;
  const message = error instanceof Error ? error.message : "";
  return /credentials are missing|login failed|login rejected/i.test(message);
}

function isTransientFailure(error: unknown): boolean {
  if (error instanceof AisRateLimitError || error instanceof AisTransientError || error instanceof AisParserError) {
    return true;
  }
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return /timeout|network|cloudflare|econnreset|fetch failed/.test(message);
}

async function clearStoredSession(admin: AdminClient, subscriptionId: string, now: Date): Promise<void> {
  await admin
    .from("radar_subscriptions")
    .update({ ais_session_enc: null, updated_at: now.toISOString() })
    .eq("id", subscriptionId);
}

async function ensureSession(
  admin: AdminClient,
  sub: SubscriptionRow,
  transport: AisTransport,
  dek: Buffer,
  now: Date,
  options: { forceLogin?: boolean } = {},
): Promise<{ sessionCookie: string; loggedIn: boolean }> {
  if (!options.forceLogin) {
    const existing = decryptRadarSecret(sub.ais_session_enc, dek);
    if (existing) return { sessionCookie: existing, loggedIn: false };
  }

  if (sub.logins_last_24h >= 2) {
    throw new AisLoginBudgetError();
  }

  const email = decryptRadarSecret(sub.ais_email_enc, dek);
  const password = decryptRadarSecret(sub.ais_password_enc, dek);
  if (!email || !password) {
    throw new AisAuthError("AIS credentials are missing");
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
  const slotDateTime = formatColombianDateTime(slot.date, slot.time);
  const currentAppointmentDate = formatColombianDate(sub.current_appointment_date);
  const ascLine = slot.ascDate
    ? slot.ascTime
      ? `CAS/ASC: ${formatColombianDateTime(slot.ascDate, slot.ascTime)}.`
      : `CAS/ASC: ${formatColombianDate(slot.ascDate)}.`
    : "";
  const text = [
    `Encontramos un cupo el ${slotDateTime} en la Embajada de Bogotá.`,
    ascLine,
    `Tu cita actual es el ${currentAppointmentDate}.`,
    "Confirma en tu cuenta de Vistoly si quieres reprogramar. Nadie puede garantizar una visa ni una fecha.",
    "La tasa consular USD 185 se paga aparte, directo a la Embajada.",
  ]
    .filter(Boolean)
    .join(" ");

  await sendWhatsAppTemplate({
    admin,
    userId: sub.owner_id,
    email: profile?.email ?? null,
    phone: await decryptOwnerPhone(admin, sub.owner_id, profile?.phone_enc),
    templateKey: "radar_slot_found",
    templateName: "radar_slot_found",
    templateLanguage: "es",
    templateBodyParams: [slotDateTime, currentAppointmentDate],
    templateButtonPayloads: ["confirm_slot", "keep_current", "pause_radar"],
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
    await admin
      .from("radar_subscriptions")
      .update({
        checks_last_24h: 0,
        logins_last_24h: 0,
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
  }
  if (checks >= 70) {
    const next = computeNextCheckAt(now, false, rng);
    await admin
      .from("radar_subscriptions")
      .update({ next_check_at: next.toISOString(), updated_at: now.toISOString() })
      .eq("id", sub.id);
    return { subscriptionId, status: sub.status, reason: "budget" };
  }
  if (!sub.ais_session_enc && logins >= 2) {
    const until = nextPollingWindowStart(now);
    await admin
      .from("radar_subscriptions")
      .update({
        status: "cooldown",
        cooldown_until: until.toISOString(),
        next_check_at: until.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
    return { subscriptionId, status: "cooldown", reason: "login_budget" };
  }

  const fleet = await fleetCounts(admin);
  const fleetDegraded = isFleetCircuitBreakerOpen(fleet.activeCount, fleet.cooldownCount);
  if (fleetDegraded) {
    await appendRadarEvent(admin, sub.id, "circuit_breaker_engaged", fleet);
  }

  const applyTransientCooldown = async (error: unknown, reason: string): Promise<RadarTickResult> => {
    const minutes = transientBackoffMinutes(sub.consecutive_empty_count);
    const until = new Date(now.getTime() + minutes * 60_000);
    await admin
      .from("radar_subscriptions")
      .update({
        status: "cooldown",
        consecutive_empty_count: sub.consecutive_empty_count + 1,
        last_checked_at: now.toISOString(),
        next_check_at: until.toISOString(),
        cooldown_until: until.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", sub.id);
    await appendRadarEvent(admin, sub.id, error instanceof AisParserError ? "parser_error" : "soft_ban_cooldown", {
      message: error instanceof Error ? error.message : "unknown",
      reason,
      backoff_minutes: minutes,
    });
    return { subscriptionId, status: "cooldown", reason };
  };

  try {
    const dek = await ownerDek(admin, sub.owner_id);
    let working = { ...sub, checks_last_24h: checks, logins_last_24h: logins };
    let session = await ensureSession(admin, working, transport, dek, now);
    let slot: RadarSlot | null;
    try {
      slot = await findPairedSlot(transport, sub, session.sessionCookie);
    } catch (error) {
      if (!(error instanceof AisSessionExpiredError)) throw error;
      await clearStoredSession(admin, sub.id, now);
      working = { ...working, ais_session_enc: null, logins_last_24h: session.loggedIn ? logins + 1 : logins };
      if (working.logins_last_24h >= 2) {
        throw new AisLoginBudgetError();
      }
      session = await ensureSession(admin, working, transport, dek, now, { forceLogin: true });
      slot = await findPairedSlot(transport, sub, session.sessionCookie);
    }
    const nextCheck = computeNextCheckAt(now, fleetDegraded, rng);
    const { data: latest } = await admin
      .from("radar_subscriptions")
      .select("logins_last_24h")
      .eq("id", sub.id)
      .maybeSingle();
    const loginsNow =
      latest?.logins_last_24h ?? (session.loggedIn ? logins + 1 : logins);

    if (!slot) {
      const consecutive = sub.consecutive_empty_count + 1;
      const streak = evaluateEmptyStreak(consecutive);
      await admin
        .from("radar_subscriptions")
        .update({
          status: streak.cooldown ? "cooldown" : "active",
          consecutive_empty_count: consecutive,
          checks_last_24h: checks + 1,
          logins_last_24h: loginsNow,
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
        logins_last_24h: loginsNow,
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
    if (error instanceof AisLoginBudgetError || error instanceof AisSessionExpiredError) {
      const until = nextPollingWindowStart(now);
      await admin
        .from("radar_subscriptions")
        .update({
          status: "cooldown",
          ais_session_enc: null,
          last_checked_at: now.toISOString(),
          next_check_at: until.toISOString(),
          cooldown_until: until.toISOString(),
          updated_at: now.toISOString(),
        })
        .eq("id", sub.id);
      await appendRadarEvent(admin, sub.id, "soft_ban_cooldown", {
        reason: "login_budget_or_session",
        message: error instanceof Error ? error.message : "unknown",
      });
      return { subscriptionId, status: "cooldown", reason: "login_budget" };
    }
    if (isHardAuthFailure(error)) {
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
        reason: "auth",
      });
      return { subscriptionId, status: "error", reason: "auth" };
    }
    if (isTransientFailure(error) || error instanceof Error) {
      return applyTransientCooldown(error, isTransientFailure(error) ? "transient" : "tick_retry");
    }
    return applyTransientCooldown(error, "tick_retry");
  }
}

const RADAR_BATCH_SIZE = 20;
const RADAR_CONCURRENCY = Math.max(1, Math.min(12, Number(process.env.AIS_RADAR_CONCURRENCY ?? 4) || 4));
const RADAR_LEASE_SECONDS = 180;
const RADAR_TIME_BUDGET_MS = 240_000;

async function mapPool<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()));
  return results;
}

async function expirePendingSlots(admin: AdminClient, now: Date): Promise<number> {
  const { data, error } = await admin.rpc("expire_pending_radar_slots", { p_now: now.toISOString() });
  if (!error && typeof data === "number") return data;

  const { fetchAllPages } = await import("@/lib/db/pagination");
  const pending = await fetchAllPages<{ id: string; pending_expires_at: string | null }>((from, to) =>
    admin
      .from("radar_subscriptions")
      .select("id, pending_expires_at")
      .eq("status", "awaiting_confirmation")
      .range(from, to),
  );
  let expired = 0;
  for (const row of pending) {
    if (!row.pending_expires_at || new Date(row.pending_expires_at) > now) continue;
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
      .eq("id", row.id);
    await appendRadarEvent(admin, row.id, "confirmation_declined", { reason: "pending_expired" });
    expired += 1;
  }
  return expired;
}

async function claimDueRadarIds(admin: AdminClient, worker: string, now: Date): Promise<string[]> {
  const { data, error } = await admin.rpc("claim_due_radar_subscriptions", {
    p_limit: RADAR_BATCH_SIZE,
    p_worker: worker,
    p_lease_seconds: RADAR_LEASE_SECONDS,
    p_now: now.toISOString(),
  });
  if (!error && Array.isArray(data)) {
    return data.map((row) => row.id);
  }

  const { fetchAllPages } = await import("@/lib/db/pagination");
  const rows = await fetchAllPages<{
    id: string;
    status: string;
    next_check_at: string | null;
    cooldown_until: string | null;
  }>((from, to) =>
    admin.from("radar_subscriptions").select("id, status, next_check_at, cooldown_until").range(from, to),
  );
  return rows
    .filter((row) => {
      if (row.status !== "active" && row.status !== "cooldown") return false;
      if (row.status === "cooldown" && row.cooldown_until && new Date(row.cooldown_until) > now) return false;
      if (row.next_check_at && new Date(row.next_check_at) > now) return false;
      return true;
    })
    .slice(0, RADAR_BATCH_SIZE)
    .map((row) => row.id);
}

async function releaseClaim(admin: AdminClient, subscriptionId: string, worker: string): Promise<void> {
  await admin.rpc("release_radar_claim", { p_subscription_id: subscriptionId, p_worker: worker });
}

export async function runDueRadarTicks(
  admin: AdminClient,
  options: { now?: Date; transport?: AisTransport; rng?: () => number; deadlineMs?: number } = {},
): Promise<{ processed: number; expired: number; results: RadarTickResult[] }> {
  const now = options.now ?? new Date();
  const expired = await expirePendingSlots(admin, now);
  const worker = `radar-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const deadline = Math.min(Date.now() + RADAR_TIME_BUDGET_MS, options.deadlineMs ?? Number.POSITIVE_INFINITY);
  const results: RadarTickResult[] = [];

  while (Date.now() < deadline) {
    const claimed = await claimDueRadarIds(admin, worker, options.now ?? new Date());
    if (claimed.length === 0) break;
    const batch = await mapPool(claimed, RADAR_CONCURRENCY, async (subscriptionId) => {
      try {
        return await runRadarTick(admin, subscriptionId, options);
      } finally {
        await releaseClaim(admin, subscriptionId, worker);
      }
    });
    results.push(...batch);
    if (claimed.length < RADAR_BATCH_SIZE) break;
  }

  return { processed: results.length, expired, results };
}

export async function readCurrentAppointmentDate(
  admin: AdminClient,
  sub: SubscriptionRow,
  transport: AisTransport,
): Promise<string> {
  const dek = await ownerDek(admin, sub.owner_id);
  const now = new Date();
  let session = await ensureSession(admin, sub, transport, dek, now);
  try {
    const html = await transport.readConfirmedAppointment({
      sessionCookie: session.sessionCookie,
      scheduleId: sub.schedule_id,
      countryCode: sub.country_code,
    });
    return parseConfirmedAppointment(html).date;
  } catch (error) {
    if (!(error instanceof AisSessionExpiredError)) throw error;
    await clearStoredSession(admin, sub.id, now);
    session = await ensureSession(admin, { ...sub, ais_session_enc: null }, transport, dek, now, { forceLogin: true });
    const html = await transport.readConfirmedAppointment({
      sessionCookie: session.sessionCookie,
      scheduleId: sub.schedule_id,
      countryCode: sub.country_code,
    });
    return parseConfirmedAppointment(html).date;
  }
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
  const now = new Date();
  const run = async (sessionCookie: string) => {
    const page = await transport.getAppointmentPage({
      sessionCookie,
      scheduleId: sub.schedule_id,
      countryCode: sub.country_code,
    });
    const tokens = parseAppointmentForm(page);
    await transport.submitReschedule({
      sessionCookie,
      scheduleId: sub.schedule_id,
      countryCode: sub.country_code,
      consulateDate: sub.pending_slot_date!,
      consulateTime: sub.pending_slot_time!,
      ascDate: sub.pending_asc_date,
      ascTime: sub.pending_asc_time,
      authenticityToken: tokens.authenticityToken,
      csrfToken: tokens.csrfToken,
    });
  };

  let session = await ensureSession(admin, sub, transport, dek, now);
  try {
    await run(session.sessionCookie);
  } catch (error) {
    if (!(error instanceof AisSessionExpiredError)) throw error;
    await clearStoredSession(admin, sub.id, now);
    session = await ensureSession(admin, { ...sub, ais_session_enc: null }, transport, dek, now, { forceLogin: true });
    await run(session.sessionCookie);
  }
}
