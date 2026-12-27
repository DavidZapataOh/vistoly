import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { latestMarketingConsent } from "@/lib/messaging/consent";
import { sendResendEmail } from "@/lib/messaging/resend";
import { canContact, type MessageCategory } from "@/lib/messaging/schedule";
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

export async function drainQueuedMessages(admin: AdminClient, now: Date = new Date()) {
  const due = await fetchAllPages<{
    id: string;
    user_id: string;
    channel: string;
    category: string;
    template_key: string;
    scheduled_for: string | null;
  }>((from, to) =>
    admin
      .from("message_log")
      .select("id, user_id, channel, category, template_key, scheduled_for")
      .in("status", ["queued", "failed"])
      .order("scheduled_for", { ascending: true })
      .range(from, to),
  );

  let sent = 0;
  let skipped = 0;
  let deferred = 0;

  for (const row of due) {
    if (row.scheduled_for && new Date(row.scheduled_for) > now) {
      deferred += 1;
      continue;
    }

    const { data: profile } = await admin.from("profiles").select("email").eq("id", row.user_id).maybeSingle();
    const consent = await latestMarketingConsent(admin, row.user_id);
    const category = row.category as MessageCategory;
    const decision = canContact({
      now,
      category,
      channel: "email",
      hasMarketingConsent: consent.hasMarketingConsent,
      isUnsubscribed: consent.isUnsubscribed,
      recentMessages: [],
    });

    if (!decision.allowed) {
      deferred += 1;
      continue;
    }

    const copy = TEMPLATE_COPY[row.template_key] ?? {
      subject: "Actualización de Vistoly",
      text: "Tienes una actualización en tu cuenta de Vistoly.",
    };

    if (!profile?.email) {
      await admin.from("message_log").update({ status: "skipped" }).eq("id", row.id);
      skipped += 1;
      continue;
    }

    const result = await sendResendEmail({
      to: profile.email,
      subject: copy.subject,
      text: copy.text,
    });

    if (!result.sent) {
      await admin
        .from("message_log")
        .update({
          status: result.reason === "provider_not_configured" ? "skipped" : "failed",
        })
        .eq("id", row.id);
      skipped += 1;
      continue;
    }

    await admin
      .from("message_log")
      .update({ status: "sent", sent_at: now.toISOString() })
      .eq("id", row.id);
    sent += 1;
  }

  return { examined: due.length, sent, skipped, deferred };
}
