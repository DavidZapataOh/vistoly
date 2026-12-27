import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { runRadarTick } from "@/lib/ais-radar/engine";
import { MockAisTransport } from "@/lib/ais-radar/transport";
import { encryptRadarSecret, ownerDek } from "@/lib/ais-radar/vault";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const GROUP = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TRAVELER = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const SUB = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const NOW = new Date("2026-12-14T15:00:00.000Z");

function mockState() {
  return {
    email: "radar@example.com",
    password: "secret",
    sessionCookie: "mock-yatri-session",
    consulateDays: [{ date: "2026-05-10", business_day: true }],
    consulateTimes: {
      "2026-05-10": { available_times: ["08:30"], business_times: ["08:30"] },
    },
    ascDays: [{ date: "2026-05-09", business_day: true }],
    ascTimes: {
      "2026-05-09": { available_times: ["07:00"], business_times: ["07:00"] },
    },
    confirmedDate: "2026-08-20",
    confirmedTime: "09:00",
    confirmedAscDate: "2026-08-19",
    confirmedAscTime: "07:00",
    vanishOnConfirm: false,
    failReschedule: false,
  };
}

describe("radar slot found notifications", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.WHATSAPP_ACCESS_TOKEN = "wa_test_token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
    process.env.RESEND_API_KEY = "re_test";
    process.env.RESEND_FROM_EMAIL = "hola@vistoly.com";
    memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: null,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
        },
      ],
    });
    memory.tables.travel_groups.push({
      id: GROUP,
      owner_id: USER,
      radar_paid_at: null,
      created_at: NOW.toISOString(),
    });
    const admin = asAdminClient(memory);
    const dek = await ownerDek(admin as never, USER);
    memory.tables.profiles[0]!.phone_enc = encryptRadarSecret("+573001112233", dek);
    memory.tables.radar_subscriptions.push({
      id: SUB,
      group_id: GROUP,
      owner_id: USER,
      status: "active",
      mode: "alert_only",
      country_code: "es-co",
      consulate_facility_id: 25,
      asc_facility_id: 26,
      needs_asc: true,
      schedule_id: "12345",
      current_appointment_date: "2026-08-20",
      target_min_date: "2026-04-01",
      target_max_date: "2026-07-01",
      ais_email_enc: encryptRadarSecret("radar@example.com", dek),
      ais_password_enc: encryptRadarSecret("secret", dek),
      ais_session_enc: encryptRadarSecret("mock-yatri-session", dek),
      checks_last_24h: 0,
      logins_last_24h: 0,
      consecutive_empty_count: 0,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
  });

  it("sends the radar_slot_found template with formatted Colombian dates", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      void _init;
      const url = String(input);
      if (url.includes("graph.facebook.com")) {
        return new Response(JSON.stringify({ messages: [{ id: "wamid.slot" }] }), { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    });
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    const result = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });

    expect(result.status).toBe("awaiting_confirmation");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as {
      type: string;
      template: { name: string; language: { code: string }; components: Array<Record<string, unknown>> };
    };
    expect(payload.type).toBe("template");
    expect(payload.template.name).toBe("radar_slot_found");
    expect(payload.template.language.code).toBe("es");
    expect(payload.template.components[0]).toEqual({
      type: "body",
      parameters: [
        { type: "text", text: "10 de mayo de 2026 a las 8:30 a. m." },
        { type: "text", text: "20 de agosto de 2026" },
      ],
    });
    expect(payload.template.components.slice(1)).toEqual([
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
    expect(memory.tables.message_log.some((row) => row.channel === "whatsapp" && row.status === "sent")).toBe(true);
  });

  it("falls back to Resend email with readable dates and the CAS/ASC line", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("graph.facebook.com")) {
        return new Response("whatsapp failed", { status: 500 });
      }
      if (url.includes("api.resend.com")) {
        return new Response(JSON.stringify({ id: "email_slot" }), { status: 200 });
      }
      void init;
      return new Response("unexpected", { status: 500 });
    });
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    const result = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });

    expect(result.status).toBe("awaiting_confirmation");
    const emailCall = fetchImpl.mock.calls.find((call) => String(call[0]).includes("api.resend.com"));
    expect(emailCall).toBeTruthy();
    const emailPayload = JSON.parse(String(emailCall?.[1]?.body)) as { subject: string; text: string };
    expect(emailPayload.subject).toBe("Hay un cupo de cita más cercano");
    expect(emailPayload.text).toContain("10 de mayo de 2026 a las 8:30 a. m.");
    expect(emailPayload.text).toContain("CAS/ASC: 9 de mayo de 2026 a las 7:00 a. m.");
    expect(emailPayload.text).toContain("20 de agosto de 2026");
    expect(emailPayload.text).toContain("Nadie puede garantizar una visa ni una fecha.");
    expect(emailPayload.text).toContain("La tasa consular USD 185 se paga aparte, directo a la Embajada.");
    expect(memory.tables.message_log.some((row) => row.channel === "email" && row.status === "sent")).toBe(true);
  });
});
