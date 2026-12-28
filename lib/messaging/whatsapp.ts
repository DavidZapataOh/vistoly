import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { latestMarketingConsent } from "@/lib/messaging/consent";
import { sendResendEmail } from "@/lib/messaging/resend";
import { waitForResendRequest, waitForWhatsAppSlot } from "@/lib/messaging/provider-limits";
import {
  canContact,
  nextSendSlot,
  type MessageCategory,
  type RecentMessage,
} from "@/lib/messaging/schedule";

type AdminClient = SupabaseClient<Database>;

export type WhatsAppButtonId = "confirm_slot" | "keep_current" | "pause_radar";

export const WHATSAPP_BUTTONS: Array<{ id: WhatsAppButtonId; title: string }> = [
  { id: "confirm_slot", title: "Confirmar cita" },
  { id: "keep_current", title: "Mantener actual" },
  { id: "pause_radar", title: "Pausar radar" },
];

const WHATSAPP_BUTTON_ALIASES: Record<string, WhatsAppButtonId> = {
  confirm_slot: "confirm_slot",
  keep_current: "keep_current",
  pause_radar: "pause_radar",
  "confirmar cita": "confirm_slot",
  "mantener actual": "keep_current",
  "pausar radar": "pause_radar",
};

const COLOMBIAN_MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function parseTime24h(time24h: string): { hour: number; minute: number } | null {
  const match = TIME_24H.exec(time24h.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

function formatColombianClock(hour: number, minute: number): string {
  const minuteText = String(minute).padStart(2, "0");
  if (hour === 0) return `12:${minuteText} a. m.`;
  if (hour < 12) return `${hour}:${minuteText} a. m.`;
  if (hour === 12 && minute === 0) return "12:00 m.";
  if (hour === 12) return `12:${minuteText} p. m.`;
  return `${hour - 12}:${minuteText} p. m.`;
}

/** Formats YYYY-MM-DD as natural Colombian Spanish without UTC day shifts. */
export function formatColombianDate(isoDate: string): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  return `${parts.day} de ${COLOMBIAN_MONTHS[parts.month - 1]} de ${parts.year}`;
}

/** Formats YYYY-MM-DD and HH:MM as natural Colombian Spanish date and time. */
export function formatColombianDateTime(isoDate: string, time24h: string): string {
  const dateText = formatColombianDate(isoDate);
  const time = parseTime24h(time24h);
  if (!time) return `${dateText} a las ${time24h}`;
  return `${dateText} a las ${formatColombianClock(time.hour, time.minute)}`;
}

export function normalizeWhatsAppButtonId(value: string | null | undefined): WhatsAppButtonId | null {
  if (!value) return null;
  return WHATSAPP_BUTTON_ALIASES[value.trim().toLowerCase()] ?? null;
}

export function normalizePhoneE164(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("3")) {
    digits = `57${digits}`;
  }
  if (digits.startsWith("57") && digits.length === 12 && digits[2] === "3") {
    return `+${digits}`;
  }
  if (trimmed.startsWith("+") && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

export function hashPhone(phone: string): string {
  const normalized = normalizePhoneE164(phone) ?? normalizePhone(phone);
  return createHash("sha256").update(normalized).digest("hex");
}

export function normalizePhone(phone: string): string {
  return normalizePhoneE164(phone) ?? phone.replace(/[^\d+]/g, "").replace(/^00/, "+");
}

export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
}

export function verifyWhatsAppSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const expected = `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
  const received = signatureHeader.trim();
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(received, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return timingSafeEqual(expectedBuf, receivedBuf);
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
    channel: "email" | "whatsapp";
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

async function postWhatsApp(
  admin: AdminClient,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch,
  recipient: string,
): Promise<boolean> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) return false;
  const slot = await waitForWhatsAppSlot(admin, recipient);
  if (!slot) return false;
  const { fetchWithTimeout } = await import("@/lib/http/timeout");
  const response = await fetchWithTimeout(
    `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    15_000,
    fetchImpl,
  );
  return response.ok;
}

export type OutboundNotifyInput = {
  admin: AdminClient;
  userId: string;
  email: string | null;
  phone: string | null;
  category?: MessageCategory;
  templateKey: string;
  subject: string;
  text: string;
  buttons?: boolean;
  templateLanguage?: string;
  templateBodyParams?: string[];
  templateButtonPayloads?: WhatsAppButtonId[];
  now?: Date;
  fetchImpl?: typeof fetch;
};

type TemplateComponent =
  | { type: "body"; parameters: Array<{ type: "text"; text: string }> }
  | {
      type: "button";
      sub_type: "quick_reply";
      index: string;
      parameters: Array<{ type: "payload"; payload: WhatsAppButtonId }>;
    };

function buildTemplateComponents(input: OutboundNotifyInput): TemplateComponent[] | undefined {
  if (input.templateBodyParams === undefined && input.templateButtonPayloads === undefined) {
    return undefined;
  }
  const components: TemplateComponent[] = [];
  if (input.templateBodyParams) {
    components.push({
      type: "body",
      parameters: input.templateBodyParams.map((text) => ({ type: "text", text })),
    });
  }
  if (input.templateButtonPayloads) {
    input.templateButtonPayloads.forEach((payload, index) => {
      components.push({
        type: "button",
        sub_type: "quick_reply",
        index: String(index),
        parameters: [{ type: "payload", payload }],
      });
    });
  }
  return components;
}

export type OutboundNotifyResult = {
  channel: "whatsapp" | "email" | "none";
  status: "sent" | "skipped" | "failed" | "queued";
};

export async function sendWhatsAppTemplate(input: OutboundNotifyInput & { templateName: string }): Promise<OutboundNotifyResult> {
  return dispatchOutbound({ ...input, buttons: false, templateName: input.templateName });
}

export async function sendWhatsAppInteractiveButtons(input: OutboundNotifyInput): Promise<OutboundNotifyResult> {
  return dispatchOutbound({ ...input, buttons: true });
}

async function dispatchOutbound(
  input: OutboundNotifyInput & { templateName?: string },
): Promise<OutboundNotifyResult> {
  const now = input.now ?? new Date();
  const category = input.category ?? "transactional";
  const fetchImpl = input.fetchImpl ?? fetch;
  const consent = await latestMarketingConsent(input.admin, input.userId);
  const recent = await recentMessages(input.admin, input.userId);
  const useWhatsApp = whatsappConfigured() && Boolean(input.phone);
  const channel = useWhatsApp ? "whatsapp" : "email";

  const decision = canContact({
    now,
    category,
    channel,
    hasMarketingConsent: consent.hasMarketingConsent,
    isUnsubscribed: consent.isUnsubscribed,
    recentMessages: recent,
  });

  if (!decision.allowed) {
    const scheduled =
      decision.reason === "outside_ley_2300_window"
        ? decision.nextSlot.toISOString()
        : nextSendSlot(now, category).toISOString();
    await logMessage(input.admin, {
      userId: input.userId,
      channel,
      category,
      templateKey: input.templateKey,
      status: decision.reason === "unsubscribed" ? "unsubscribed" : "queued",
      scheduledFor: scheduled,
    });
    return { channel, status: decision.reason === "unsubscribed" ? "skipped" : "queued" };
  }

  if (useWhatsApp && input.phone) {
    const templateComponents = buildTemplateComponents(input);
    const payload = input.buttons
      ? {
          messaging_product: "whatsapp",
          to: normalizePhone(input.phone).replace(/^\+/, ""),
          type: "interactive",
          interactive: {
            type: "button",
            body: { text: input.text },
            action: {
              buttons: WHATSAPP_BUTTONS.map((button) => ({
                type: "reply",
                reply: { id: button.id, title: button.title },
              })),
            },
          },
        }
      : {
          messaging_product: "whatsapp",
          to: normalizePhone(input.phone).replace(/^\+/, ""),
          type: "template",
          template: {
            name: input.templateName ?? input.templateKey,
            language: { code: input.templateLanguage ?? "es" },
            ...(templateComponents ? { components: templateComponents } : {}),
          },
        };
    try {
      const ok = await postWhatsApp(
        input.admin,
        payload,
        fetchImpl,
        normalizePhone(input.phone).replace(/^\+/, ""),
      );
      await logMessage(input.admin, {
        userId: input.userId,
        channel: "whatsapp",
        category,
        templateKey: input.templateKey,
        status: ok ? "sent" : "failed",
        sentAt: ok ? now.toISOString() : null,
      });
      if (ok) return { channel: "whatsapp", status: "sent" };
    } catch {
      await logMessage(input.admin, {
        userId: input.userId,
        channel: "whatsapp",
        category,
        templateKey: input.templateKey,
        status: "failed",
      });
    }
  }

  if (!input.email) {
    await logMessage(input.admin, {
      userId: input.userId,
      channel: "email",
      category,
      templateKey: input.templateKey,
      status: "skipped",
    });
    return { channel: "none", status: "skipped" };
  }

  const emailDecision = canContact({
    now,
    category,
    channel: "email",
    hasMarketingConsent: consent.hasMarketingConsent,
    isUnsubscribed: consent.isUnsubscribed,
    recentMessages: recent,
  });
  if (!emailDecision.allowed) {
    await logMessage(input.admin, {
      userId: input.userId,
      channel: "email",
      category,
      templateKey: input.templateKey,
      status: "queued",
      scheduledFor:
        emailDecision.reason === "outside_ley_2300_window"
          ? emailDecision.nextSlot.toISOString()
          : nextSendSlot(now, category).toISOString(),
    });
    return { channel: "email", status: "queued" };
  }

  const emailSlot = await waitForResendRequest(input.admin);
  const emailed = emailSlot
    ? await sendResendEmail({
        to: input.email,
        subject: input.subject,
        text: input.text,
        fetchImpl,
      })
    : { sent: false as const, reason: "send_failed" as const };
  await logMessage(input.admin, {
    userId: input.userId,
    channel: "email",
    category,
    templateKey: input.templateKey,
    status: emailed.sent ? "sent" : emailed.reason === "provider_not_configured" ? "skipped" : "failed",
    sentAt: emailed.sent ? now.toISOString() : null,
  });
  return {
    channel: "email",
    status: emailed.sent ? "sent" : emailed.reason === "provider_not_configured" ? "skipped" : "failed",
  };
}

export function readOwnerPhone(phoneEnc: string | null | undefined): string | null {
  if (!phoneEnc) return null;
  return normalizePhoneE164(phoneEnc);
}
