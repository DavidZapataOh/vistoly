import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { sendResendBatch, type ResendBatchItem } from "@/lib/messaging/resend";
import { canContact, type MessageCategory, type RecentMessage } from "@/lib/messaging/schedule";
import { fetchAllPages } from "@/lib/db/pagination";
import { RESEND_BATCH_SIZE, waitForResendRequest } from "@/lib/messaging/provider-limits";

type AdminClient = SupabaseClient<Database>;

const TEMPLATE_COPY: Record<string, { subject: string; text: string }> = {
  expediente_incomplete: {
    subject: "Tu expediente de Vistoly sigue abierto",
    text: "Puedes retomar las secciones pendientes cuando quieras. La tasa consular se paga aparte, directo a la Embajada.",
  },
  checkout_ready: {
    subject: "Tu DS-160 está listo para revisión",
    text: "Cuando quieras, revisa el desglose y continúa. La tasa consular USD 185 se paga directo a la Embajada.",
  },
  ds160_copy: {
    subject: "Copia tu DS-160 campo por campo",
    text: "El copiloto ya está abierto. Copia cada valor en CEAC y firma tú mismo.",
  },
  interview_practice: {
    subject: "Practica la entrevista con tus propias respuestas",
    text: "Abre /practica y responde con los mismos datos de tu DS-160.",
  },
  outcome_followup: {
    subject: "Cuando tengas el resultado, cuéntanos",
    text: "En tu cuenta puedes marcar Aprobada o Negada (214(b)). Si hay una negación, el siguiente intento no tiene costo de servicio.",
  },
  second_attempt: {
    subject: "Puedes iniciar un segundo intento sin costo de servicio",
    text: "Si te negaron la visa, el siguiente intento con Vistoly no tiene costo de servicio. La tasa consular se paga otra vez, directo a la Embajada.",
  },
  practice_nudge: {
    subject: "Cuando quieras, practica con tus tarjetas",
    text: "La práctica usa tus respuestas del DS-160. No hay puntajes ni promesas de resultado.",
  },
  radar_slot_found: {
    subject: "Hay un cupo de cita más cercano",
    text: "Encontramos un cupo más cercano. Confirma en tu cuenta de Vistoly si quieres reprogramar. Nadie puede garantizar una visa ni una fecha.",
  },
  radar_charge_link: {
    subject: "Cita reprogramada: cobro único del radar",
    text: "Verificamos el adelantamiento. El cobro único del radar se paga en el enlace de pago. La tasa consular USD 185 se paga aparte.",
  },
};

const BATCH_SIZE = 200;
const CLAIM_BATCH = RESEND_BATCH_SIZE;
const DRAIN_LEASE_SECONDS = 280;
const RADAR_TEMPLATES = new Set(["radar_slot_found", "radar_charge_link"]);

export type DrainOptions = {
  deadlineMs?: number;
  priorityOnly?: boolean;
};

export type DrainResult = {
  examined: number;
  sent: number;
  skipped: number;
  deferred: number;
  batches: number;
  busy?: boolean;
};

type DueMessage = {
  id: string;
  user_id: string;
  channel: string;
  category: string;
  template_key: string;
  scheduled_for: string | null;
};

type Sendable = {
  row: DueMessage;
  email: string;
  copy: { subject: string; text: string };
  category: MessageCategory;
};

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

function remainingMs(deadlineMs?: number): number {
  if (!deadlineMs) return Number.POSITIVE_INFINITY;
  return deadlineMs - Date.now();
}

function rpcMissing(message: string): boolean {
  return /could not find|does not exist|schema cache|unknown_rpc/i.test(message);
}

async function acquireDrainLease(admin: AdminClient, worker: string, now: Date): Promise<boolean> {
  const result = await admin.rpc("try_acquire_drain_lease", {
    p_worker: worker,
    p_lease_seconds: DRAIN_LEASE_SECONDS,
    p_now: now.toISOString(),
  });
  if (result.error) {
    if (rpcMissing(result.error.message)) return true;
    throw new Error(result.error.message);
  }
  return result.data === true;
}

async function releaseDrainLease(admin: AdminClient, worker: string): Promise<void> {
  const result = await admin.rpc("release_drain_lease", { p_worker: worker });
  if (result.error && !rpcMissing(result.error.message)) {
    throw new Error(result.error.message);
  }
}

async function claimBatch(
  admin: AdminClient,
  worker: string,
  now: Date,
  priorityOnly: boolean,
): Promise<DueMessage[]> {
  const claimedResult = await admin.rpc("claim_due_messages", {
    p_limit: CLAIM_BATCH,
    p_worker: worker,
    p_lease_seconds: 120,
    p_now: now.toISOString(),
    p_priority_only: priorityOnly,
  });
  if (claimedResult.error) {
    if (!rpcMissing(claimedResult.error.message)) {
      throw new Error(claimedResult.error.message);
    }
    const fallback = await admin
      .from("message_log")
      .select("id, user_id, channel, category, template_key, scheduled_for")
      .in("status", ["queued", "failed"])
      .order("scheduled_for", { ascending: true })
      .range(0, CLAIM_BATCH - 1);
    if (fallback.error) throw new Error(fallback.error.message);
    const rows = (fallback.data ?? []).filter((row) => !priorityOnly || RADAR_TEMPLATES.has(row.template_key));
    rows.sort((left, right) => {
      const leftPriority = RADAR_TEMPLATES.has(left.template_key) ? 0 : 1;
      const rightPriority = RADAR_TEMPLATES.has(right.template_key) ? 0 : 1;
      return leftPriority - rightPriority;
    });
    const claimedUntil = new Date(now.getTime() + 120_000).toISOString();
    for (const row of rows) {
      await admin
        .from("message_log")
        .update({ claimed_by: worker, claimed_until: claimedUntil })
        .eq("id", row.id)
        .in("status", ["queued", "failed"]);
    }
    return rows;
  }
  return (claimedResult.data ?? []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    channel: row.channel,
    category: row.category,
    template_key: row.template_key,
    scheduled_for: row.scheduled_for,
  }));
}

async function releaseClaim(admin: AdminClient, id: string, worker: string): Promise<void> {
  await admin
    .from("message_log")
    .update({ claimed_until: null, claimed_by: null })
    .eq("id", id)
    .eq("claimed_by", worker);
}

async function markClaimed(
  admin: AdminClient,
  id: string,
  worker: string,
  patch: Record<string, unknown>,
): Promise<boolean> {
  const updated = await admin
    .from("message_log")
    .update({ ...patch, claimed_until: null, claimed_by: null })
    .eq("id", id)
    .eq("claimed_by", worker)
    .in("status", ["queued", "failed"])
    .select("id");
  return (updated.data ?? []).length > 0;
}

async function loadRecipientState(admin: AdminClient, userIds: string[]) {
  const profiles = new Map<string, string | null>();
  const consents = new Map<string, { hasMarketingConsent: boolean; isUnsubscribed: boolean }>();
  const recentByUser = new Map<string, RecentMessage[]>();
  const sentTemplates = new Map<string, Set<string>>();

  for (const batch of chunk(userIds, BATCH_SIZE)) {
    const { data: profileRows } = await admin.from("profiles").select("id, email").in("id", batch);
    for (const row of profileRows ?? []) profiles.set(row.id, row.email);

    const { data: consentRows } = await admin
      .from("consent_logs")
      .select("subject_id, granted, created_at, id")
      .eq("purpose", "marketing")
      .in("subject_id", batch)
      .order("created_at", { ascending: false });
    for (const row of consentRows ?? []) {
      if (consents.has(row.subject_id)) continue;
      consents.set(row.subject_id, {
        hasMarketingConsent: row.granted === true,
        isUnsubscribed: row.granted === false,
      });
    }

    const sentRows = await fetchAllPages<{
      user_id: string;
      category: string;
      channel: string;
      template_key: string;
      sent_at: string | null;
      status: string;
    }>((from, to) =>
      admin
        .from("message_log")
        .select("user_id, category, channel, template_key, sent_at, status")
        .in("user_id", batch)
        .eq("status", "sent")
        .range(from, to),
    );
    for (const row of sentRows) {
      if (!row.sent_at) continue;
      const list = recentByUser.get(row.user_id) ?? [];
      list.push({
        category: row.category as RecentMessage["category"],
        channel: row.channel as RecentMessage["channel"],
        sentAt: String(row.sent_at),
      });
      recentByUser.set(row.user_id, list);
      const templates = sentTemplates.get(row.user_id) ?? new Set<string>();
      templates.add(`${row.channel}:${row.template_key}`);
      sentTemplates.set(row.user_id, templates);
    }
  }

  return { profiles, consents, recentByUser, sentTemplates };
}

async function sendEmailBatch(
  admin: AdminClient,
  worker: string,
  now: Date,
  items: Sendable[],
  recentByUser: Map<string, RecentMessage[]>,
  sentTemplates: Map<string, Set<string>>,
  deadlineMs?: number,
): Promise<{ sent: number; skipped: number; released: boolean }> {
  if (items.length === 0) return { sent: 0, skipped: 0, released: false };

  const slot = await waitForResendRequest(admin, deadlineMs);
  if (!slot) {
    for (const item of items) await releaseClaim(admin, item.row.id, worker);
    return { sent: 0, skipped: 0, released: true };
  }

  const payload: ResendBatchItem[] = items.map((item) => ({
    to: item.email,
    subject: item.copy.subject,
    text: item.copy.text,
  }));
  const idempotencyKey = `drain:${items.map((item) => item.row.id).join(",")}`
    .slice(0, 256);
  const result = await sendResendBatch(payload, { idempotencyKey });

  const ids = items.map((item) => item.row.id);
  if (!result.ok) {
    await admin
      .from("message_log")
      .update({
        status: result.reason === "provider_not_configured" ? "skipped" : "failed",
        claimed_until: null,
        claimed_by: null,
      })
      .in("id", ids)
      .eq("claimed_by", worker)
      .in("status", ["queued", "failed"]);
    return { sent: 0, skipped: items.length, released: false };
  }

  const sentAt = now.toISOString();
  const updated = await admin
    .from("message_log")
    .update({ status: "sent", sent_at: sentAt, claimed_until: null, claimed_by: null })
    .in("id", ids)
    .eq("claimed_by", worker)
    .in("status", ["queued", "failed"])
    .select("id");
  const updatedIds = new Set((updated.data ?? []).map((row) => row.id));
  let sent = 0;
  let skipped = 0;
  for (const item of items) {
    if (!updatedIds.has(item.row.id)) {
      skipped += 1;
      continue;
    }
    const recent = recentByUser.get(item.row.user_id) ?? [];
    recent.push({ category: item.category, channel: "email", sentAt });
    recentByUser.set(item.row.user_id, recent);
    sent += 1;
  }
  return { sent, skipped, released: false };
}

export async function drainQueuedMessages(
  admin: AdminClient,
  now: Date = new Date(),
  options: DrainOptions = {},
): Promise<DrainResult> {
  const worker = `drain-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const deadlineMs = options.deadlineMs;
  const priorityOnly = options.priorityOnly === true;

  const acquired = await acquireDrainLease(admin, worker, now);
  if (!acquired) {
    return { examined: 0, sent: 0, skipped: 0, deferred: 0, batches: 0, busy: true };
  }

  let examined = 0;
  let sent = 0;
  let skipped = 0;
  let deferred = 0;
  let batches = 0;

  try {
    while (remainingMs(deadlineMs) > 1_000) {
      const due = await claimBatch(admin, worker, now, priorityOnly);
      if (due.length === 0) break;
      batches += 1;
      examined += due.length;

      const { profiles, consents, recentByUser, sentTemplates } = await loadRecipientState(
        admin,
        [...new Set(due.map((row) => row.user_id))],
      );

      const sendable: Sendable[] = [];
      let progressed = 0;

      for (let index = 0; index < due.length; index += 1) {
        const row = due[index]!;
        if (remainingMs(deadlineMs) <= 1_000) {
          for (const leftover of due.slice(index)) {
            await releaseClaim(admin, leftover.id, worker);
          }
          break;
        }

        if (row.scheduled_for && new Date(row.scheduled_for) > now) {
          await releaseClaim(admin, row.id, worker);
          deferred += 1;
          continue;
        }

        const templateKey = `${row.channel}:${row.template_key}`;
        const alreadySent = sentTemplates.get(row.user_id)?.has(templateKey);
        if (alreadySent) {
          await markClaimed(admin, row.id, worker, { status: "skipped" });
          skipped += 1;
          progressed += 1;
          continue;
        }

        const consent = consents.get(row.user_id) ?? { hasMarketingConsent: false, isUnsubscribed: false };
        const category = row.category as MessageCategory;
        const recent = recentByUser.get(row.user_id) ?? [];
        const decision = canContact({
          now,
          category,
          channel: "email",
          hasMarketingConsent: consent.hasMarketingConsent,
          isUnsubscribed: consent.isUnsubscribed,
          recentMessages: recent,
        });

        if (!decision.allowed) {
          const nextSlot =
            "nextSlot" in decision && decision.nextSlot ? decision.nextSlot.toISOString() : row.scheduled_for;
          await admin
            .from("message_log")
            .update({
              claimed_until: null,
              claimed_by: null,
              scheduled_for: nextSlot,
            })
            .eq("id", row.id)
            .eq("claimed_by", worker);
          deferred += 1;
          continue;
        }

        const copy = TEMPLATE_COPY[row.template_key] ?? {
          subject: "Actualización de Vistoly",
          text: "Tienes una actualización en tu cuenta de Vistoly.",
        };

        const email = profiles.get(row.user_id);
        if (!email) {
          await markClaimed(admin, row.id, worker, { status: "skipped" });
          skipped += 1;
          progressed += 1;
          continue;
        }

        const reserved = sentTemplates.get(row.user_id) ?? new Set<string>();
        reserved.add(templateKey);
        sentTemplates.set(row.user_id, reserved);
        sendable.push({ row, email, copy, category });
      }

      if (sendable.length > 0) {
        const batchResult = await sendEmailBatch(
          admin,
          worker,
          now,
          sendable,
          recentByUser,
          sentTemplates,
          deadlineMs,
        );
        sent += batchResult.sent;
        skipped += batchResult.skipped;
        progressed += batchResult.sent + batchResult.skipped;
        if (batchResult.released) break;
      }

      if (progressed === 0 && due.length > 0) {
        break;
      }
    }
  } finally {
    await releaseDrainLease(admin, worker);
  }

  return { examined, sent, skipped, deferred, batches };
}
