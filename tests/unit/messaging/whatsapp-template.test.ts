import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";
import {
  normalizePhoneE164,
  readOwnerPhone,
  sendWhatsAppInteractiveButtons,
  sendWhatsAppTemplate,
} from "@/lib/messaging/whatsapp";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const NOW = new Date("2026-12-14T15:00:00.000Z");

describe("sendWhatsAppTemplate", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.WHATSAPP_ACCESS_TOKEN = "wa_test_token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
    memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
  });

  it("posts body parameters and quick-reply button payloads to the Cloud API", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200 });
    });
    const result = await sendWhatsAppTemplate({
      admin: asAdminClient(memory) as never,
      userId: USER,
      email: "ana@example.com",
      phone: "573001112233",
      templateKey: "radar_slot_found",
      templateName: "radar_slot_found",
      templateLanguage: "es",
      templateBodyParams: ["15 de marzo de 2027 a las 8:30 a. m.", "20 de noviembre de 2027"],
      templateButtonPayloads: ["confirm_slot", "keep_current", "pause_radar"],
      subject: "Hay un cupo de cita más cercano",
      text: "Encontramos un cupo.",
      now: NOW,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ channel: "whatsapp", status: "sent" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const init = fetchImpl.mock.calls[0]?.[1];
    const payload = JSON.parse(String(init?.body)) as {
      type: string;
      template: {
        name: string;
        language: { code: string };
        components: Array<Record<string, unknown>>;
      };
    };
    expect(payload.type).toBe("template");
    expect(payload.template.name).toBe("radar_slot_found");
    expect(payload.template.language.code).toBe("es");
    expect(normalizePhoneE164("+1 415 555 0100")).toBe("+14155550100");
    expect(readOwnerPhone(null)).toBeNull();
    expect(readOwnerPhone("3001112233")).toBe("+573001112233");

    const interactive = await sendWhatsAppInteractiveButtons({
      admin: asAdminClient(memory) as never,
      userId: USER,
      email: "ana@example.com",
      phone: "573001112233",
      templateKey: "radar_slot_found",
      subject: "Hay un cupo",
      text: "Encontramos un cupo.",
      now: NOW,
      fetchImpl: (async () => new Response("{}", { status: 200 })) as typeof fetch,
    });
    expect(interactive).toEqual({ channel: "whatsapp", status: "sent" });

    expect(payload.template.components).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", text: "15 de marzo de 2027 a las 8:30 a. m." },
          { type: "text", text: "20 de noviembre de 2027" },
        ],
      },
      {
        type: "button",
        sub_type: "quick_reply",
        index: "0",
        parameters: [{ type: "payload", payload: "confirm_slot" }],
      },
      {
        type: "button",
        sub_type: "quick_reply",
        index: "1",
        parameters: [{ type: "payload", payload: "keep_current" }],
      },
      {
        type: "button",
        sub_type: "quick_reply",
        index: "2",
        parameters: [{ type: "payload", payload: "pause_radar" }],
      },
    ]);
  });
});
