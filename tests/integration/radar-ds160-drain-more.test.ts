import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";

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

describe("radar validation, copilot lock, and deferred drain", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.CRON_SECRET = "cron-secret";
    delete process.env.KMS_KEY_ID;
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.BOLD_API_URL;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  it("rejects incomplete radar activation and reads an empty radar state", async () => {
    const expediente = await import("@/app/api/expediente/route");
    await expediente.GET(new Request("http://localhost/api/expediente"));
    const radar = await import("@/app/api/radar/route");
    const empty = await radar.GET();
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toMatchObject({ subscription: null });

    const missing = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mandateAccepted: true, aisEmail: "radar@example.com" }),
      }),
    );
    expect(missing.status).toBe(400);

    const badDates = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateAccepted: true,
          aisEmail: "radar@example.com",
          aisPassword: "secret",
          scheduleId: "12345",
          currentAppointmentDate: "20-08-2026",
          targetMinDate: "2026-04-01",
          targetMaxDate: "2026-07-01",
        }),
      }),
    );
    expect(badDates.status).toBe(400);

    const inverted = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateAccepted: true,
          aisEmail: "radar@example.com",
          aisPassword: "secret",
          scheduleId: "12345",
          currentAppointmentDate: "2026-08-20",
          targetMinDate: "2026-07-01",
          targetMaxDate: "2026-04-01",
        }),
      }),
    );
    expect(inverted.status).toBe(400);

    const foreign = await radar.POST(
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
          groupId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
        }),
      }),
    );
    expect(foreign.status).toBe(404);
  });

  it("keeps the DS-160 copilot locked before payment", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { GET } = await import("@/app/api/ds160/route");
    const invalid = await GET(new Request("http://localhost/api/ds160?travelerId=bad"));
    expect(invalid.status).toBe(400);
    const locked = await GET(new Request(`http://localhost/api/ds160?travelerId=${hub.activeTravelerId}`));
    expect(locked.status).toBe(200);
    await expect(locked.json()).resolves.toMatchObject({ unlocked: false, reason: "payment_required" });
  });

  it("defers a claimed message whose schedule is still in the future", async () => {
    const memory = memoryRef.current!;
    memory.tables.message_log.push({
      id: "msg-future",
      user_id: USER,
      channel: "email",
      category: "transactional",
      template_key: "checkout_ready",
      status: "queued",
      scheduled_for: "2026-12-15T15:00:00.000Z",
      claimed_until: null,
      claimed_by: null,
      sent_at: null,
    });
    const admin = asAdminClient(memory) as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
    };
    const original = admin.rpc.bind(admin);
    admin.rpc = async (fn, args) => {
      if (fn === "claim_due_messages") {
        return { data: memory.tables.message_log, error: null };
      }
      return original(fn, args);
    };
    const result = await drainQueuedMessages(admin as never, new Date("2026-12-14T15:00:00.000Z"));
    expect(result.deferred).toBe(1);
    expect(memory.tables.message_log[0]?.status).toBe("queued");
  });

  it("returns 429 when checkout is rate limited and runs a reconcile job", async () => {
    const memory = memoryRef.current!;
    memory.rateLimitAllowed = false;
    const checkout = await import("@/app/api/checkout/route");
    const limited = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(limited.status).toBe(429);

    memory.rateLimitAllowed = true;
    memory.tables.background_jobs.push({
      id: "job-recon",
      kind: "reconcile_payments",
      status: "queued",
      attempts: 0,
      max_attempts: 3,
      run_after: "2020-01-01T00:00:00.000Z",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
    );
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(
      new Request("http://localhost/api/cron/jobs", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { jobs: Array<{ kind: string; status: string }> };
    expect(body.jobs.some((job) => job.kind === "reconcile_payments" && job.status === "succeeded")).toBe(true);
    vi.unstubAllGlobals();
  });

  it("skips reconcile when Bold is not configured", async () => {
    delete process.env.BOLD_WEBHOOK_SECRET;
    const { GET } = await import("@/app/api/cron/reconcile-payments/route");
    const response = await GET(
      new Request("http://localhost/api/cron/reconcile-payments", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, skipped: true, reason: "bold_unconfigured" });
  });
});
