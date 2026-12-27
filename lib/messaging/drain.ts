import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { sendResendEmail } from "@/lib/messaging/resend";
import { canContact, type MessageCategory, type RecentMessage } from "@/lib/messaging/schedule";
import { fetchAllPages } from "@/lib/db/pagination";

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
    text: "Verificamos el adelantamiento. El cobro único del radar se paga con Bold. La tasa consular USD 185 se paga aparte.",
  },
};

const BATCH_SIZE = 200;
const DRAIN_LIMIT = 200;

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

export async function drainQueuedMessages(admin: AdminClient, now: Date = new Date()) {
  const worker = `drain-${now.getTime()}`;
  const claimedResult = await admin.rpc("claim_due_messages", {
    p_limit: DRAIN_LIMIT,
    p_worker: worker,
    p_lease_seconds: 120,
    p_now: now.toISOString(),
  });
  let due: Array<{
    id: string;
    user_id: string;
    channel: string;
    category: string;
    template_key: string;
    scheduled_for: string | null;
  }> = [];
  if (claimedResult.error) {
    if (!/could not find|does not exist|schema cache|unknown_rpc/i.test(claimedResult.error.message)) {
      throw new Error(claimedResult.error.message);
    }
    const fallback = await admin
      .from("message_log")
      .select("id, user_id, channel, category, template_key, scheduled_for")
      .in("status", ["queued", "failed"])
      .order("scheduled_for", { ascending: true })
      .range(0, DRAIN_LIMIT - 1);
    if (fallback.error) throw new Error(fallback.error.message);
    due = fallback.data ?? [];
  } else {
    due = (claimedResult.data ?? []).map((row) => ({
      id: row.id,
      user_id: row.user_id,
      channel: row.channel,
      category: row.category,
      template_key: row.template_key,
      scheduled_for: row.scheduled_for,
    }));
  }

  const userIds = [...new Set(due.map((row) => row.user_id))];
  const profiles = new Map<string, string | null>();
  const consents = new Map<string, { hasMarketingConsent: boolean; isUnsubscribed: boolean }>();
  const recentByUser = new Map<string, RecentMessage[]>();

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
      sent_at: string | null;
      status: string;
    }>((from, to) =>
      admin
        .from("message_log")
        .select("user_id, category, channel, sent_at, status")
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
    }
  }

  let sent = 0;
  let skipped = 0;
  let deferred = 0;

  for (const row of due) {
    if (row.scheduled_for && new Date(row.scheduled_for) > now) {
      deferred += 1;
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
      await admin
        .from("message_log")
        .update({ claimed_until: null, claimed_by: null })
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
      await admin
        .from("message_log")
        .update({ status: "skipped", claimed_until: null, claimed_by: null })
        .eq("id", row.id)
        .eq("claimed_by", worker);
      skipped += 1;
      continue;
    }

    const result = await sendResendEmail({
      to: email,
      subject: copy.subject,
      text: copy.text,
    });

    if (!result.sent) {
      await admin
        .from("message_log")
        .update({
          status: result.reason === "provider_not_configured" ? "skipped" : "failed",
          claimed_until: null,
          claimed_by: null,
        })
        .eq("id", row.id);
      skipped += 1;
      continue;
    }

    const sentAt = now.toISOString();
    await admin
      .from("message_log")
      .update({ status: "sent", sent_at: sentAt, claimed_until: null, claimed_by: null })
      .eq("id", row.id);
    recent.push({ category, channel: "email", sentAt });
    recentByUser.set(row.user_id, recent);
    sent += 1;
  }

  return { examined: due.length, sent, skipped, deferred };
}
