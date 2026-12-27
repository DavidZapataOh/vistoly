import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { fiscalYearInBogota, canContact, nextSendSlot, type MessageCategory, type RecentMessage } from "./schedule";
import { latestMarketingConsent } from "./consent";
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

async function alreadySent(admin: AdminClient, userId: string, templateKey: string): Promise<boolean> {
  const { data } = await admin
    .from("message_log")
    .select("id, status, template_key")
    .eq("user_id", userId)
    .eq("template_key", templateKey);
  return (data ?? []).some((row) => row.status === "sent" || row.status === "queued" || row.status === "failed");
}

async function recentMessages(admin: AdminClient, userId: string): Promise<RecentMessage[]> {
  const { data } = await admin
    .from("message_log")
    .select("category, channel, sent_at, status")
    .eq("user_id", userId);
  return (data ?? [])
    .filter((row) => row.status === "sent" && row.sent_at)
    .map((row) => ({
      category: row.category as RecentMessage["category"],
      channel: row.channel as RecentMessage["channel"],
      sentAt: String(row.sent_at),
    }));
}

async function logMessage(
  admin: AdminClient,
  row: {
    userId: string;
    channel: "email";
    category: MessageCategory;
    templateKey: string;
    status: "queued" | "sent" | "skipped" | "failed" | "unsubscribed";
    scheduledFor?: string | null;
    sentAt?: string | null;
  },
) {
  await admin.from("message_log").insert({
    user_id: row.userId,
    channel: row.channel,
    category: row.category,
    template_key: row.templateKey,
    status: row.status,
    scheduled_for: row.scheduledFor ?? null,
    sent_at: row.sentAt ?? null,
  });
}

async function latestStatusForOwner(admin: AdminClient, userId: string): Promise<string | null> {
  const { data: travelers } = await admin.from("travelers").select("id").eq("owner_id", userId).is("deleted_at", null);
  const ids = (travelers ?? []).map((row) => row.id);
  if (ids.length === 0) return null;
  const { data: applications } = await admin
    .from("applications")
    .select("status, created_at, traveler_id")
    .in("traveler_id", ids)
    .order("created_at", { ascending: false });
  return applications?.[0]?.status ?? null;
}

export async function runFollowUpSequences(admin: AdminClient, now: Date = new Date()) {
  const drained = await drainQueuedMessages(admin, now);
  const profiles = await fetchAllPages<{ id: string; email: string | null }>((from, to) =>
    admin.from("profiles").select("id, email").order("id", { ascending: true }).range(from, to),
  );
  let evaluated = 0;
  let sent = 0;
  let skipped = 0;

  for (const profile of profiles) {
    const status = await latestStatusForOwner(admin, profile.id);
    if (!status) continue;
    const consent = await latestMarketingConsent(admin, profile.id);
    const recent = await recentMessages(admin, profile.id);

    for (const sequence of SEQUENCES) {
      if (!sequence.statuses.includes(status)) continue;
      if (await alreadySent(admin, profile.id, sequence.templateKey)) continue;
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
        await logMessage(admin, {
          userId: profile.id,
          channel: "email",
          category: sequence.category,
          templateKey: sequence.templateKey,
          status: decision.reason === "unsubscribed" ? "unsubscribed" : "queued",
          scheduledFor: scheduled,
        });
        skipped += 1;
        continue;
      }

      if (!profile.email) {
        await logMessage(admin, {
          userId: profile.id,
          channel: "email",
          category: sequence.category,
          templateKey: sequence.templateKey,
          status: "skipped",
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
        await logMessage(admin, {
          userId: profile.id,
          channel: "email",
          category: sequence.category,
          templateKey: sequence.templateKey,
          status: result.reason === "provider_not_configured" ? "skipped" : "failed",
        });
        skipped += 1;
        continue;
      }

      const sentAt = now.toISOString();
      await logMessage(admin, {
        userId: profile.id,
        channel: "email",
        category: sequence.category,
        templateKey: sequence.templateKey,
        status: "sent",
        sentAt,
      });
      recent.push({ category: sequence.category, channel: "email", sentAt });
      sent += 1;
    }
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
