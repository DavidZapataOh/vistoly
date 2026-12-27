import { NextResponse } from "next/server";
import { confirmRadarSlot } from "@/lib/ais-radar/service";
import { recordMarketingUnsubscribe } from "@/lib/messaging/consent";
import {
  hashPhone,
  normalizePhoneE164,
  normalizeWhatsAppButtonId,
  verifyWhatsAppSignature,
  type WhatsAppButtonId,
} from "@/lib/messaging/whatsapp";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (token && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return new NextResponse("Forbidden", { status: 403, headers: { "Content-Type": "text/plain" } });
}

type InboundMessage = {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  button?: { payload?: string; text?: string };
  interactive?: { button_reply?: { id?: string; title?: string } };
};

function extractMessages(payload: unknown): InboundMessage[] {
  if (!payload || typeof payload !== "object") return [];
  const entry = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entry)) return [];
  const messages: InboundMessage[] = [];
  for (const item of entry) {
    const changes = item && typeof item === "object" ? (item as { changes?: unknown }).changes : null;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = change && typeof change === "object" ? (change as { value?: unknown }).value : null;
      const list = value && typeof value === "object" ? (value as { messages?: unknown }).messages : null;
      if (!Array.isArray(list)) continue;
      for (const message of list) {
        if (message && typeof message === "object") messages.push(message as InboundMessage);
      }
    }
  }
  return messages;
}

function actionFromMessage(message: InboundMessage): {
  payloadType: string;
  actionKey: WhatsAppButtonId | null;
  text: string;
} {
  const text = (message.text?.body ?? message.button?.text ?? message.interactive?.button_reply?.title ?? "").trim();
  const actionKey =
    normalizeWhatsAppButtonId(message.interactive?.button_reply?.id) ??
    normalizeWhatsAppButtonId(message.interactive?.button_reply?.title) ??
    normalizeWhatsAppButtonId(message.button?.payload) ??
    normalizeWhatsAppButtonId(message.button?.text);
  if (message.interactive?.button_reply) {
    return { payloadType: "interactive", actionKey, text };
  }
  if (message.button) {
    return { payloadType: "button", actionKey, text };
  }
  return { payloadType: message.type ?? "text", actionKey: null, text };
}

async function ownerIdForPhone(admin: ReturnType<typeof createAdminClient>, phone: string): Promise<string | null> {
  const withPlus = phone.trim().startsWith("+") ? phone : `+${phone.replace(/\D/g, "")}`;
  const normalized = normalizePhoneE164(withPlus) ?? normalizePhoneE164(phone);
  if (!normalized) return null;
  const { data } = await admin.from("profiles").select("id").eq("phone_hash", hashPhone(normalized)).maybeSingle();
  return data?.id ?? null;
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const secret = process.env.WHATSAPP_APP_SECRET?.trim() ?? "";
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyWhatsAppSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const messages = extractMessages(payload);
    const processed: string[] = [];

    for (const message of messages) {
      const providerMessageId = message.id?.trim();
      const from = message.from?.trim();
      if (!providerMessageId || !from) continue;

      const { data: existing } = await admin
        .from("whatsapp_inbound_events")
        .select("provider_message_id")
        .eq("provider_message_id", providerMessageId)
        .maybeSingle();
      if (existing) {
        processed.push(providerMessageId);
        continue;
      }

      const parsed = actionFromMessage(message);
      const { error } = await admin.from("whatsapp_inbound_events").insert({
        provider_message_id: providerMessageId,
        from_phone_hash: hashPhone(from),
        payload_type: parsed.payloadType,
        action_key: parsed.actionKey,
      });
      if (error) {
        processed.push(providerMessageId);
        continue;
      }

      const ownerId = await ownerIdForPhone(admin, from);
      const command = parsed.text.toUpperCase();
      if (command === "STOP" || command === "BAJA") {
        if (ownerId) {
          await recordMarketingUnsubscribe(admin, ownerId);
          await admin.from("message_log").insert({
            user_id: ownerId,
            channel: "whatsapp",
            category: "marketing",
            template_key: "unsubscribe",
            status: "unsubscribed",
          });
          await confirmRadarSlot(admin, ownerId, "pause_radar");
        }
        processed.push(providerMessageId);
        continue;
      }

      if (ownerId && parsed.actionKey) {
        await confirmRadarSlot(admin, ownerId, parsed.actionKey);
      }
      processed.push(providerMessageId);
    }

    return NextResponse.json({ ok: true, processed });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo procesar el webhook" }, { status: 500 });
  }
}
