import { createHmac, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { hashPhone } from "@/lib/messaging/whatsapp";

vi.mock("server-only", () => ({}));

const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: null }, error: null }) },
  }),
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const GROUP = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const SUB = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const SECRET = "whatsapp_app_secret";

function sign(raw: string): string {
  return `sha256=${createHmac("sha256", SECRET).update(raw, "utf8").digest("hex")}`;
}

function inbound(message: Record<string, unknown>) {
  return JSON.stringify({
    entry: [{ changes: [{ value: { messages: [message] } }] }],
  });
}

describe("WhatsApp webhook", () => {
  beforeEach(() => {
    process.env.WHATSAPP_VERIFY_TOKEN = "verify-me";
    process.env.WHATSAPP_APP_SECRET = SECRET;
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [
        {
          id: USER,
          email: "ana@example.com",
          phone_enc: "encrypted-not-plaintext",
          phone_hash: hashPhone("+573001112233"),
        },
      ],
    });
    memoryRef.current.tables.travel_groups.push({
      id: GROUP,
      owner_id: USER,
      radar_paid_at: null,
      created_at: new Date().toISOString(),
    });
    memoryRef.current.tables.radar_subscriptions.push({
      id: SUB,
      group_id: GROUP,
      owner_id: USER,
      status: "awaiting_confirmation",
      mode: "alert_only",
      country_code: "es-co",
      consulate_facility_id: 25,
      asc_facility_id: 26,
      needs_asc: true,
      schedule_id: "123",
      current_appointment_date: "2026-08-20",
      target_min_date: "2026-04-01",
      target_max_date: "2026-07-01",
      pending_slot_date: "2026-05-10",
      pending_slot_time: "08:00",
      pending_expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    });
  });

  it("returns the raw hub.challenge as text/plain", async () => {
    const { GET } = await import("@/app/api/whatsapp/webhook/route");
    const response = await GET(
      new Request("http://localhost/api/whatsapp/webhook?hub.verify_token=verify-me&hub.challenge=abc123"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/text\/plain/);
    expect(await response.text()).toBe("abc123");
  });

  it("rejects an invalid signature with 401", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({ id: "wamid.1", from: "573001112233", type: "text", text: { body: "hola" } });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": "sha256=deadbeef" },
        body: raw,
      }),
    );
    expect(response.status).toBe(401);
  });

  it("deduplicates a repeated provider message id", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({
      id: "wamid.dup",
      from: "573001112233",
      type: "interactive",
      interactive: { button_reply: { id: "keep_current", title: "Mantener actual" } },
    });
    const request = () =>
      POST(
        new Request("http://localhost/api/whatsapp/webhook", {
          method: "POST",
          headers: { "X-Hub-Signature-256": sign(raw) },
          body: raw,
        }),
      );
    expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(200);
    expect(memoryRef.current!.tables.whatsapp_inbound_events).toHaveLength(1);
    expect(memoryRef.current!.tables.radar_events.filter((row) => row.event_type === "confirmation_declined")).toHaveLength(
      1,
    );
  });

  it("applies an interactive pause button once", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({
      id: "wamid.pause",
      from: "573001112233",
      type: "interactive",
      interactive: { button_reply: { id: "pause_radar", title: "Pausar radar" } },
    });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(response.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("paused");
  });

  it("applies a template quick-reply payload id", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({
      id: "wamid.button.payload",
      from: "573001112233",
      type: "button",
      button: { payload: "keep_current", text: "Mantener actual" },
    });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(response.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("active");
    expect(memoryRef.current!.tables.whatsapp_inbound_events[0]?.action_key).toBe("keep_current");
    expect(memoryRef.current!.tables.whatsapp_inbound_events[0]?.payload_type).toBe("button");
  });

  it("maps a Spanish template button label when the payload is missing", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({
      id: "wamid.button.label",
      from: "573001112233",
      type: "button",
      button: { text: "  Pausar radar " },
    });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(response.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("paused");
    expect(memoryRef.current!.tables.whatsapp_inbound_events[0]?.action_key).toBe("pause_radar");
  });

  it("maps an interactive Spanish button title to the canonical action", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({
      id: "wamid.interactive.title",
      from: "573001112233",
      type: "interactive",
      interactive: { button_reply: { title: "  Mantener actual " } },
    });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(response.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("active");
    expect(memoryRef.current!.tables.whatsapp_inbound_events[0]?.action_key).toBe("keep_current");
  });

  it("honors BAJA opt-out and pauses the radar", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({ id: "wamid.baja", from: "573001112233", type: "text", text: { body: "BAJA" } });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(response.status).toBe(200);
    expect(memoryRef.current!.tables.consent_logs.some((row) => row.purpose === "marketing" && row.granted === false)).toBe(
      true,
    );
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("paused");
  });

  it("matches inbound WhatsApp only by exact normalized E.164 hash", async () => {
    const other = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    memoryRef.current!.tables.profiles.push({
      id: other,
      email: "otra@example.com",
      phone_enc: "encrypted-other",
      phone_hash: hashPhone("+573001112200"),
    });
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const raw = inbound({
      id: "wamid.suffix",
      from: "573001112233",
      type: "interactive",
      interactive: { button_reply: { id: "keep_current", title: "Mantener actual" } },
    });
    const response = await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(response.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("active");

    memoryRef.current!.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    const mismatch = inbound({
      id: "wamid.other",
      from: "573001112200",
      type: "interactive",
      interactive: { button_reply: { id: "pause_radar", title: "Pausar radar" } },
    });
    await POST(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign(mismatch) },
        body: mismatch,
      }),
    );
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("awaiting_confirmation");
  });

  it("falls back to Resend email when WhatsApp env is unset", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.RESEND_FROM_EMAIL = "hola@vistoly.com";
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "email_1" }), { status: 200 }));
    const { sendWhatsAppInteractiveButtons } = await import("@/lib/messaging/whatsapp");
    const result = await sendWhatsAppInteractiveButtons({
      admin: asAdminClient(memoryRef.current!) as never,
      userId: USER,
      email: "ana@example.com",
      phone: "573001112233",
      templateKey: "radar_slot_found",
      subject: "Hay un cupo de cita más cercano",
      text: "Encontramos un cupo más cercano.",
      now: new Date("2026-12-14T15:00:00.000Z"),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.channel).toBe("email");
    expect(result.status).toBe("sent");
    expect(memoryRef.current!.tables.message_log.some((row) => row.channel === "email" && row.status === "sent")).toBe(
      true,
    );
  });
});
