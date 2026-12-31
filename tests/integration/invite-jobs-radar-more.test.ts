import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptGroupInvite, createGroupInvite } from "@/lib/groups/invites";
import { confirmRadarSlot } from "@/lib/ais-radar/service";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { runRadarTick } from "@/lib/ais-radar/engine";
import { MockAisTransport } from "@/lib/ais-radar/transport";
import { encryptRadarSecret, ownerDek } from "@/lib/ais-radar/vault";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { completeDs160Answers } from "../helpers/complete-ds160";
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
const GUEST = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const NOW = new Date("2026-12-14T15:00:00.000Z");

describe("invite capacity, jobs kinds, and radar confirmation", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.CRON_SECRET = "cron-secret";
    process.env.BOLD_ENV = "sandbox";
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [
        { id: USER, email: "ana@example.com" },
        { id: GUEST, email: "guest@example.com" },
      ],
    });
    seedPersonalConsent(memoryRef.current, USER);
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  it("refuses invites and acceptances when the group is already full", async () => {
    const expediente = await import("@/app/api/expediente/route");
    await expediente.GET(new Request("http://localhost/api/expediente"));
    const groupId = memoryRef.current!.tables.travel_groups[0]?.id as string;
    const admin = asAdminClient(memoryRef.current!) as never;
    const created = await createGroupInvite(admin, USER, { invitedLabel: "Prima" });
    expect(created.ok).toBe(true);
    for (let index = 0; index < 5; index += 1) {
      memoryRef.current!.tables.group_members.push({
        group_id: groupId,
        traveler_id: `extra-${index}`,
        role: "acompanante",
        is_minor: true,
      });
    }
    const fullInvite = await createGroupInvite(admin, USER, {});
    expect(fullInvite).toMatchObject({ ok: false, status: 400 });
    if (!created.ok) return;
    const accepted = await acceptGroupInvite(admin, GUEST, "guest@example.com", created.token);
    expect(accepted).toMatchObject({ ok: false, status: 400 });
  });

  it("returns 500 when an invite cannot be stored or a guest traveler cannot be created", async () => {
    const expediente = await import("@/app/api/expediente/route");
    await expediente.GET(new Request("http://localhost/api/expediente"));
    memoryRef.current = createMemoryAdmin({
      profiles: [
        { id: USER, email: "ana@example.com" },
        { id: GUEST, email: "guest@example.com" },
      ],
      failOn: [{ table: "group_invites", op: "insert" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    await expediente.GET(new Request("http://localhost/api/expediente"));
    const admin = asAdminClient(memoryRef.current) as never;
    const failed = await createGroupInvite(admin, USER, {});
    expect(failed).toMatchObject({ ok: false, status: 500 });

    memoryRef.current = createMemoryAdmin({
      profiles: [
        { id: USER, email: "ana@example.com" },
        { id: GUEST, email: "guest@example.com" },
      ],
    });
    seedPersonalConsent(memoryRef.current, USER);
    await expediente.GET(new Request("http://localhost/api/expediente"));
    const created = await createGroupInvite(asAdminClient(memoryRef.current) as never, USER, {});
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const failing = createMemoryAdmin({
      profiles: memoryRef.current.tables.profiles,
      failOn: [{ table: "travelers", op: "insert" }],
    });
    failing.tables.travel_groups = memoryRef.current.tables.travel_groups;
    failing.tables.group_members = memoryRef.current.tables.group_members;
    failing.tables.group_invites = memoryRef.current.tables.group_invites;
    failing.tables.travelers = memoryRef.current.tables.travelers;
    const blocked = await acceptGroupInvite(asAdminClient(failing) as never, GUEST, "guest@example.com", created.token);
    expect(blocked).toMatchObject({ ok: false, status: 500 });
  });

  it("runs drain, retention, and fulfillment jobs", async () => {
    for (const kind of ["drain_messages", "vault_retention", "fulfill_payment", "anonymous_cleanup"]) {
      memoryRef.current!.tables.background_jobs.push({
        id: `job-${kind}`,
        kind,
        status: "queued",
        attempts: 0,
        max_attempts: 3,
        run_after: "2020-01-01T00:00:00.000Z",
      });
    }
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(
      new Request("http://localhost/api/cron/jobs", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { jobs: Array<{ status: string }> };
    expect(body.jobs.every((job) => job.status === "succeeded")).toBe(true);
  });

  it("engages the fleet circuit breaker and confirms a live pending slot", async () => {
    const memory = memoryRef.current!;
    const dek = await ownerDek(asAdminClient(memory) as never, USER);
    memory.tables.radar_subscriptions.push({
      id: "radar-live",
      group_id: "group",
      owner_id: USER,
      status: "active",
      mode: "alert_only",
      country_code: "es-co",
      consulate_facility_id: 25,
      asc_facility_id: 26,
      needs_asc: false,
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
      last_checked_at: NOW.toISOString(),
    });
    for (let index = 0; index < 4; index += 1) {
      memory.tables.radar_subscriptions.push({
        id: `cool-${index}`,
        owner_id: USER,
        status: "cooldown",
        cooldown_until: "2026-12-15T00:00:00.000Z",
      });
    }
    const result = await runRadarTick(asAdminClient(memory) as never, "radar-live", {
      now: NOW,
      transport: new MockAisTransport({
        email: "radar@example.com",
        password: "secret",
        sessionCookie: "mock-yatri-session",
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
    expect(result.reason).toBe("empty");
    expect(memory.tables.radar_events.some((row) => row.event_type === "circuit_breaker_engaged")).toBe(true);

    memory.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    memory.tables.radar_subscriptions[0]!.pending_expires_at = "2099-01-01T00:00:00.000Z";
    const confirmed = await confirmRadarSlot(asAdminClient(memory) as never, USER, "confirm_slot");
    expect(confirmed.ok).toBe(true);
  });

  it("reuses a pending checkout order and fails when the payment link cannot be saved", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    await PUT(
      new Request("http://localhost/answers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    const memory = memoryRef.current!;
    const groupId = memory.tables.travel_groups[0]?.id as string;
    memory.tables.orders.push({
      id: "order-pending",
      group_id: groupId,
      kind: "ds160",
      status: "pendiente",
      reference: "vis_pending",
      amount_cop: 199000,
      payment_link: "LNK_PENDING",
    });
    const checkout = await import("@/app/api/checkout/route");
    const reused = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId }),
      }),
    );
    expect(reused.status).toBe(200);
    await expect(reused.json()).resolves.toMatchObject({ orderId: "order-pending", paymentLink: "LNK_PENDING" });

    memory.tables.orders[0]!.payment_link = null;
    const failing = createMemoryAdmin({
      profiles: memory.tables.profiles,
      failOn: [{ table: "orders", op: "update" }],
    });
    failing.tables.travel_groups = memory.tables.travel_groups;
    failing.tables.group_members = memory.tables.group_members;
    failing.tables.applications = memory.tables.applications;
    failing.tables.travelers = memory.tables.travelers;
    failing.tables.consent_logs = memory.tables.consent_logs;
    failing.tables.orders = memory.tables.orders;
    memoryRef.current = failing;
    const failed = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId }),
      }),
    );
    expect(failed.status).toBe(500);
  });

  it("throws when drain claim or lease release fails unexpectedly", async () => {
    const admin = asAdminClient(memoryRef.current!) as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
    };
    const original = admin.rpc.bind(admin);
    admin.rpc = async (fn, args) => {
      if (fn === "claim_due_messages") return { data: null, error: { message: "claim exploded" } };
      return original(fn, args);
    };
    await expect(drainQueuedMessages(admin as never, NOW)).rejects.toThrow("claim exploded");

    admin.rpc = async (fn, args) => {
      if (fn === "release_drain_lease") return { data: null, error: { message: "release exploded" } };
      return original(fn, args);
    };
    await expect(drainQueuedMessages(admin as never, NOW)).rejects.toThrow("release exploded");
  });
});
