import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { completeDs160Answers } from "../helpers/complete-ds160";
import { seedPersonalConsent } from "../helpers/personal-consent";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { runDueRadarTicks } from "@/lib/ais-radar/engine";
import { MockAisTransport } from "@/lib/ais-radar/transport";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

function authed() {
  getClaims.mockResolvedValue({
    data: { claims: { sub: USER, email: "ana@example.com" } },
    error: null,
  });
}

async function travelerId() {
  const { GET } = await import("@/app/api/expediente/route");
  const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
    activeTravelerId: string;
    groupId?: string;
  };
  return hub;
}

describe("remaining server gaps", () => {
  beforeEach(() => {
    getClaims.mockReset();
    authed();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.VERCEL;
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
  });

  it("quotes and opens a sandbox checkout after the dossier is ready", async () => {
    const hub = await travelerId();
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const saved = await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(saved.status).toBe(200);
    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    const reviewed = await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(reviewed.status).toBe(200);

    const groupId = memoryRef.current!.tables.travel_groups[0]?.id as string;
    const quote = await import("@/app/api/checkout/quote/route");
    const quoted = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, amountCop: 1 }),
      }),
    );
    expect(quoted.status).toBe(200);
    const quoteBody = (await quoted.json()) as { serviceTotalCop: number; people: number };
    expect(quoteBody.people).toBe(1);
    expect(quoteBody.serviceTotalCop).toBe(199000);

    const checkout = await import("@/app/api/checkout/route");
    const started = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, amountCop: 1 }),
      }),
    );
    expect(started.status).toBe(200);
    const startedBody = (await started.json()) as { amountCop: number; checkoutUrl: string | null; paid?: boolean };
    expect(startedBody.amountCop).toBe(199000);
    expect(startedBody.checkoutUrl).toContain("/checkout/sandbox");
    expect(memoryRef.current!.tables.orders[0]?.amount_cop).toBe(199000);
  });

  it("activates, pauses, and revokes the radar without returning AIS secrets", async () => {
    await travelerId();
    const radar = await import("@/app/api/radar/route");
    const missingMandate = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aisEmail: "radar@example.com" }),
      }),
    );
    expect(missingMandate.status).toBe(400);

    const activated = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateAccepted: true,
          aisEmail: "radar@example.com",
          aisPassword: "secret",
          scheduleId: "12345",
          currentAppointmentDate: "2026-08-20",
          targetMinDate: "2026-04-01",
          targetMaxDate: "2026-07-01",
          whatsappPhone: "+573001112233",
          mode: "alert_only",
        }),
      }),
    );
    expect(activated.status).toBe(200);
    const activatedBody = (await activated.json()) as { subscription: Record<string, unknown> };
    expect(activatedBody.subscription.status).toBe("active");
    expect(JSON.stringify(activatedBody)).not.toContain("secret");
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.ais_password_enc).toBeTruthy();

    const paused = await radar.PATCH(
      new Request("http://localhost/api/radar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pause" }),
      }),
    );
    expect(paused.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("paused");

    const revoked = await radar.DELETE(new Request("http://localhost/api/radar", { method: "DELETE" }));
    expect(revoked.status).toBe(200);
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.status).toBe("revoked");
    expect(memoryRef.current!.tables.radar_subscriptions[0]?.ais_password_enc).toBeNull();
  });

  it("sends a due transactional email when Resend accepts the batch", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.RESEND_FROM_EMAIL = "hola@vistoly.com";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "email_1" }] }), { status: 200 })),
    );
    memoryRef.current!.tables.message_log.push({
      id: "msg-send",
      user_id: USER,
      channel: "email",
      category: "transactional",
      template_key: "checkout_ready",
      status: "queued",
      scheduled_for: "2026-12-14T12:00:00.000Z",
      claimed_until: null,
      claimed_by: null,
      sent_at: null,
    });
    const result = await drainQueuedMessages(
      asAdminClient(memoryRef.current!) as never,
      new Date("2026-12-14T15:00:00.000Z"),
    );
    expect(result.sent).toBe(1);
    expect(memoryRef.current!.tables.message_log[0]?.status).toBe("sent");
  });

  it("expires a stale pending radar slot and ticks a due subscription", async () => {
    const memory = memoryRef.current!;
    memory.tables.radar_subscriptions.push({
      id: "radar-due",
      group_id: "group",
      owner_id: USER,
      status: "awaiting_confirmation",
      pending_expires_at: "2026-12-14T14:00:00.000Z",
      next_check_at: "2026-12-14T14:00:00.000Z",
      cooldown_until: null,
      checks_last_24h: 0,
      logins_last_24h: 0,
      consecutive_empty_count: 0,
      ais_email_enc: null,
      ais_password_enc: null,
      ais_session_enc: null,
      schedule_id: "12345",
      country_code: "es-co",
      consulate_facility_id: 25,
      asc_facility_id: 26,
      needs_asc: false,
      current_appointment_date: "2026-08-20",
      target_min_date: "2026-04-01",
      target_max_date: "2026-07-01",
      mode: "alert_only",
    });
    const result = await runDueRadarTicks(asAdminClient(memory) as never, {
      now: new Date("2026-12-14T15:00:00.000Z"),
      transport: new MockAisTransport({
        email: "radar@example.com",
        password: "secret",
        sessionCookie: "mock",
        consulateDays: [],
        consulateTimes: {},
        ascDays: [],
        ascTimes: {},
        confirmedDate: "2026-08-20",
        confirmedTime: "09:00",
        confirmedAscDate: null,
        confirmedAscTime: null,
        vanishOnConfirm: false,
        failReschedule: false,
      }),
      rng: () => 0,
    });
    expect(result.expired).toBe(1);
    expect(memory.tables.radar_subscriptions[0]?.pending_expires_at).toBeNull();
    expect(result.processed).toBe(1);
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("error");
  });

  it("routes a signed-in user with no dossier to the scanner", async () => {
    const { GET } = await import("@/app/api/auth/destination/route");
    const response = await GET(new Request("http://localhost/api/auth/destination"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ path: "/escaner" });
  });
});
