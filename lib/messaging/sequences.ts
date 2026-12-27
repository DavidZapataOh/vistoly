import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { fiscalYearInBogota, canContact, nextSendSlot, type MessageCategory, type RecentMessage } from "./schedule";
import { sendResendEmail } from "./resend";
import { drainQueuedMessages } from "./drain";
import { summarizeYearlyRevenue } from "@/lib/payments/revenue";
import { fetchAllPages } from "@/lib/db/pagination";

type AdminClient = SupabaseClient<Database>;

type SequenceDef = {
  templateKey: string;
  category: MessageCategory;
  statuses: string[];
  subject: string;
  text: string;
};

const SEQUENCES: SequenceDef[] = [
  {
    templateKey: "expediente_incomplete",
    category: "marketing",
    statuses: ["escaner", "expediente"],
    subject: "Tu expediente de Vistoly sigue abierto",
    text: "Puedes retomar las secciones pendientes cuando quieras. La tasa consular se paga aparte, directo a la Embajada.",
  },
  {
    templateKey: "checkout_ready",
    category: "transactional",
    statuses: ["ds160_listo"],
    subject: "Tu DS-160 está listo para revisión",
    text: "Cuando quieras, revisa el desglose y continúa. La tasa consular USD 185 se paga directo a la Embajada.",
  },
  {
    templateKey: "ds160_copy",
    category: "transactional",
    statuses: ["pagado"],
    subject: "Copia tu DS-160 campo por campo",
    text: "El copiloto ya está abierto. Copia cada valor en CEAC y firma tú mismo.",
  },
  {
    templateKey: "interview_practice",
    category: "transactional",
    statuses: ["firmado", "entrevista"],
    subject: "Practica la entrevista con tus propias respuestas",
    text: "Abre /practica y responde con los mismos datos de tu DS-160.",
  },
  {
    templateKey: "outcome_followup",
    category: "transactional",
    statuses: ["firmado", "entrevista"],
    subject: "Cuando tengas el resultado, cuéntanos",
    text: "En tu cuenta puedes marcar Aprobada o Negada (214(b)). Si hay una negación, el siguiente intento no tiene costo de servicio.",
  },
  {
    templateKey: "second_attempt",
    category: "transactional",
    statuses: ["negada_214b"],
    subject: "Puedes iniciar un segundo intento sin costo de servicio",
    text: "Si te negaron la visa, el siguiente intento con Vistoly no tiene costo de servicio. La tasa consular se paga otra vez, directo a la Embajada.",
  },
  {
    templateKey: "practice_nudge",
    category: "marketing",
    statuses: ["pagado", "firmado"],
    subject: "Cuando quieras, practica con tus tarjetas",
    text: "La práctica usa tus respuestas del DS-160. No hay puntajes ni promesas de resultado.",
  },
];

const BATCH_SIZE = 200;

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

async function loadInBatches<T>(
  ids: string[],
  load: (batch: string[], from: number, to: number) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  for (const batch of chunk(ids, BATCH_SIZE)) {
    if (batch.length === 0) continue;
    rows.push(...(await fetchAllPages<T>(async (from, to) => ({ data: await load(batch, from, to), error: null }))));
  }
  return rows;
}

export async function runFollowUpSequences(admin: AdminClient, now: Date = new Date()) {
  const drained = await drainQueuedMessages(admin, now, { deadlineMs: Date.now() + 60_000 });
  const profiles = await fetchAllPages<{ id: string; email: string | null }>((from, to) =>
    admin.from("profiles").select("id, email").order("id", { ascending: true }).range(from, to),
  );
  const profileIds = profiles.map((row) => row.id);

  const travelers = await loadInBatches(profileIds, async (batch, from, to) => {
    const { data, error } = await admin
      .from("travelers")
      .select("id, owner_id")
      .in("owner_id", batch)
      .is("deleted_at", null)
      .range(from, to);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const travelerIds = travelers.map((row) => row.id);
  const travelersByOwner = new Map<string, string[]>();
  for (const traveler of travelers) {
    const list = travelersByOwner.get(traveler.owner_id) ?? [];
    list.push(traveler.id);
    travelersByOwner.set(traveler.owner_id, list);
  }

  const applications = await loadInBatches(travelerIds, async (batch, from, to) => {
    const { data, error } = await admin
      .from("applications")
      .select("status, created_at, traveler_id")
      .in("traveler_id", batch)
      .order("created_at", { ascending: false })
      .range(from, to);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const latestStatusByTraveler = new Map<string, { status: string; createdAt: string }>();
  for (const application of applications) {
    const current = latestStatusByTraveler.get(application.traveler_id);
    if (!current || application.created_at > current.createdAt) {
      latestStatusByTraveler.set(application.traveler_id, {
        status: application.status,
        createdAt: application.created_at,
      });
    }
  }

  const consents = await loadInBatches(profileIds, async (batch, from, to) => {
    const { data, error } = await admin
      .from("consent_logs")
      .select("subject_id, granted, created_at, id")
      .eq("purpose", "marketing")
      .in("subject_id", batch)
      .order("created_at", { ascending: false })
      .range(from, to);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const consentByUser = new Map<string, { hasMarketingConsent: boolean; isUnsubscribed: boolean }>();
  for (const consent of consents) {
    if (consentByUser.has(consent.subject_id)) continue;
    consentByUser.set(consent.subject_id, {
      hasMarketingConsent: consent.granted === true,
      isUnsubscribed: consent.granted === false,
    });
  }

  const messages = await loadInBatches(profileIds, async (batch, from, to) => {
    const { data, error } = await admin
      .from("message_log")
      .select("user_id, template_key, status, category, channel, sent_at")
      .in("user_id", batch)
      .range(from, to);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const messagesByUser = new Map<string, typeof messages>();
  for (const message of messages) {
    const list = messagesByUser.get(message.user_id) ?? [];
    list.push(message);
    messagesByUser.set(message.user_id, list);
  }

  let evaluated = 0;
  let sent = 0;
  let skipped = 0;
  const inserts: Array<{
    user_id: string;
    channel: "email";
    category: MessageCategory;
    template_key: string;
    status: "queued" | "sent" | "skipped" | "failed" | "unsubscribed";
    scheduled_for: string | null;
    sent_at: string | null;
  }> = [];

  for (const profile of profiles) {
    const ownedTravelers = travelersByOwner.get(profile.id) ?? [];
    let latest: { status: string; createdAt: string } | null = null;
    for (const travelerId of ownedTravelers) {
      const status = latestStatusByTraveler.get(travelerId);
      if (!status) continue;
      if (!latest || status.createdAt > latest.createdAt) latest = status;
    }
    if (!latest) continue;

    const consent = consentByUser.get(profile.id) ?? { hasMarketingConsent: false, isUnsubscribed: false };
    const userMessages = messagesByUser.get(profile.id) ?? [];
    const recent: RecentMessage[] = userMessages
      .filter((row) => row.status === "sent" && row.sent_at)
      .map((row) => ({
        category: row.category as RecentMessage["category"],
        channel: row.channel as RecentMessage["channel"],
        sentAt: String(row.sent_at),
      }));
    const seenTemplates = new Set(
      userMessages
        .filter((row) => row.status === "sent" || row.status === "queued" || row.status === "failed")
        .map((row) => row.template_key),
    );

    for (const sequence of SEQUENCES) {
      if (!sequence.statuses.includes(latest.status)) continue;
      if (seenTemplates.has(sequence.templateKey)) continue;
      evaluated += 1;

      const decision = canContact({
        now,
        category: sequence.category,
        channel: "email",
        hasMarketingConsent: consent.hasMarketingConsent,
        isUnsubscribed: consent.isUnsubscribed,
        recentMessages: recent,
      });

      if (!decision.allowed) {
        const scheduled =
          decision.reason === "outside_ley_2300_window"
            ? decision.nextSlot.toISOString()
            : nextSendSlot(now, sequence.category).toISOString();
        inserts.push({
          user_id: profile.id,
          channel: "email",
          category: sequence.category,
          template_key: sequence.templateKey,
          status: decision.reason === "unsubscribed" ? "unsubscribed" : "queued",
          scheduled_for: scheduled,
          sent_at: null,
        });
        seenTemplates.add(sequence.templateKey);
        skipped += 1;
        continue;
      }

      if (!profile.email) {
        inserts.push({
          user_id: profile.id,
          channel: "email",
          category: sequence.category,
          template_key: sequence.templateKey,
          status: "skipped",
          scheduled_for: null,
          sent_at: null,
        });
        skipped += 1;
        continue;
      }

      const result = await sendResendEmail({
        to: profile.email,
        subject: sequence.subject,
        text: sequence.text,
      });
      if (!result.sent) {
        inserts.push({
          user_id: profile.id,
          channel: "email",
          category: sequence.category,
          template_key: sequence.templateKey,
          status: result.reason === "provider_not_configured" ? "skipped" : "failed",
          scheduled_for: null,
          sent_at: null,
        });
        skipped += 1;
        continue;
      }

      const sentAt = now.toISOString();
      inserts.push({
        user_id: profile.id,
        channel: "email",
        category: sequence.category,
        template_key: sequence.templateKey,
        status: "sent",
        scheduled_for: null,
        sent_at: sentAt,
      });
      recent.push({ category: sequence.category, channel: "email", sentAt });
      seenTemplates.add(sequence.templateKey);
      sent += 1;
    }
  }

  for (const batch of chunk(inserts, BATCH_SIZE)) {
    if (batch.length === 0) continue;
    const { error } = await admin.from("message_log").insert(batch);
    if (error) throw new Error(error.message);
  }

  const alert = await maybeEmitVatAlert(admin, now);
  return { evaluated, sent, skipped, drained, vatAlert: alert };
}

async function maybeEmitVatAlert(admin: AdminClient, now: Date) {
  const fiscalYear = fiscalYearInBogota(now);
  const { data: rows } = await admin.from("revenue_ledger").select("amount_cop, fiscal_year").eq("fiscal_year", fiscalYear);
  const summary = summarizeYearlyRevenue({
    fiscalYear,
    amountsCop: (rows ?? []).map((row) => Number(row.amount_cop) || 0),
  });
  if (!summary.alert80Reached) return { emitted: false, summary };

  const { data: existing } = await admin
    .from("event_logs")
    .select("id, type, payload_min")
    .eq("type", "vat_threshold_80_alert");
  const already = (existing ?? []).some((row) => {
    const payload = row.payload_min as { fiscal_year?: number } | null;
    return payload?.fiscal_year === fiscalYear;
  });
  if (already) return { emitted: false, summary };

  await admin.from("event_logs").insert({
    application_id: null,
    type: "vat_threshold_80_alert",
    payload_min: {
      fiscal_year: fiscalYear,
      total_cop: summary.totalCop,
      threshold_cop: summary.uvtThresholdCop,
    } as unknown as Json,
  });
  return { emitted: true, summary };
}
