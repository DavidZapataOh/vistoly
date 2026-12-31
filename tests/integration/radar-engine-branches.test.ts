import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runRadarTick } from "@/lib/ais-radar/engine";
import { MockAisTransport } from "@/lib/ais-radar/transport";
import { AisTransientError } from "@/lib/ais-radar/types";
import { encryptRadarSecret, ownerDek } from "@/lib/ais-radar/vault";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const SUB = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const NOW = new Date("2026-12-14T15:00:00.000Z");

function mockState() {
  return {
    email: "radar@example.com",
    password: "secret",
    sessionCookie: "mock-yatri-session",
    consulateDays: [],
    consulateTimes: {},
    ascDays: [],
    ascTimes: {},
    confirmedDate: "2026-08-20",
    confirmedTime: "09:00",
    confirmedAscDate: "2026-08-19",
    confirmedAscTime: "07:00",
    vanishOnConfirm: false,
    failReschedule: false,
  };
}

describe("radar engine branches", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(async () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      travelers: [
        {
          id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          owner_id: USER,
          dek_wrapped: null,
          dek_provider: "env",
          dek_version: 1,
          deleted_at: null,
        },
      ],
    });
    const dek = await ownerDek(asAdminClient(memory) as never, USER);
    memory.tables.radar_subscriptions.push({
      id: SUB,
      group_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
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
      last_checked_at: null,
      cooldown_until: null,
    });
  });

  it("returns missing, inactive, and outside-window results without calling AIS", async () => {
    const transport = new MockAisTransport(mockState());
    const missing = await runRadarTick(asAdminClient(memory) as never, "missing", { now: NOW, transport });
    expect(missing).toMatchObject({ status: "missing", reason: "not_found" });

    memory.tables.radar_subscriptions[0]!.status = "paused";
    const paused = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport });
    expect(paused).toMatchObject({ status: "paused", reason: "inactive" });

    memory.tables.radar_subscriptions[0]!.status = "active";
    const night = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: new Date("2026-12-14T04:30:00.000Z"),
      transport,
    });
    expect(night.reason).toBe("outside_window");
  });

  it("keeps an active subscription in cooldown and stops at the daily check budget", async () => {
    const transport = new MockAisTransport(mockState());
    memory.tables.radar_subscriptions[0]!.status = "cooldown";
    memory.tables.radar_subscriptions[0]!.cooldown_until = "2026-12-14T18:00:00.000Z";
    const cooling = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport });
    expect(cooling).toMatchObject({ status: "cooldown", reason: "cooldown" });

    memory.tables.radar_subscriptions[0]!.status = "active";
    memory.tables.radar_subscriptions[0]!.cooldown_until = null;
    memory.tables.radar_subscriptions[0]!.checks_last_24h = 70;
    memory.tables.radar_subscriptions[0]!.last_checked_at = NOW.toISOString();
    const budget = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport, rng: () => 0 });
    expect(budget.reason).toBe("budget");
  });

  it("records an empty check and marks auth failure as error", async () => {
    const empty = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });
    expect(empty).toMatchObject({ status: "active", reason: "empty" });
    expect(memory.tables.radar_subscriptions[0]?.consecutive_empty_count).toBe(1);

    memory.tables.radar_subscriptions[0]!.ais_password_enc = encryptRadarSecret(
      "wrong",
      await ownerDek(asAdminClient(memory) as never, USER),
    );
    memory.tables.radar_subscriptions[0]!.ais_session_enc = null;
    const auth = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });
    expect(auth).toMatchObject({ status: "error", reason: "auth" });
  });

  it("logs in when no AIS session is stored and then records an empty check", async () => {
    memory.tables.radar_subscriptions[0]!.ais_session_enc = null;
    const result = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });
    expect(result).toMatchObject({ status: "active", reason: "empty" });
    expect(memory.tables.radar_subscriptions[0]?.logins_last_24h).toBe(1);
    expect(memory.tables.radar_subscriptions[0]?.ais_session_enc).toBeTruthy();
  });

  it("skips a subscription that is waiting for confirmation and cools down after the login budget", async () => {
    const transport = new MockAisTransport(mockState());
    memory.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    const waiting = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport });
    expect(waiting).toMatchObject({ status: "awaiting_confirmation", reason: "awaiting_confirmation" });

    memory.tables.radar_subscriptions[0]!.status = "active";
    memory.tables.radar_subscriptions[0]!.ais_session_enc = null;
    memory.tables.radar_subscriptions[0]!.logins_last_24h = 2;
    memory.tables.radar_subscriptions[0]!.last_checked_at = NOW.toISOString();
    const budget = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport, rng: () => 0 });
    expect(budget).toMatchObject({ status: "cooldown", reason: "login_budget" });
  });

  it("finds a consulate-only slot when the traveler does not need the ASC", async () => {
    memory.tables.radar_subscriptions[0]!.needs_asc = false;
    const state = {
      ...mockState(),
      consulateDays: [{ date: "2026-05-12", business_day: true }],
      consulateTimes: { "2026-05-12": { available_times: ["08:15"], business_times: ["08:15"] } },
    };
    const result = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(state),
      rng: () => 0,
    });
    expect(result).toMatchObject({ status: "awaiting_confirmation", reason: "slot_found" });
    expect(memory.tables.radar_subscriptions[0]?.pending_slot_date).toBe("2026-05-12");
    expect(memory.tables.radar_subscriptions[0]?.pending_asc_date).toBeNull();
  });

  it("treats a timeout message and a non-Error throw as cooldown", async () => {
    const timeoutTransport = new MockAisTransport(mockState());
    timeoutTransport.getDays = async () => {
      throw new Error("network timeout");
    };
    const timedOut = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: timeoutTransport,
      rng: () => 0,
    });
    expect(timedOut.status).toBe("cooldown");

    memory.tables.radar_subscriptions[0]!.status = "active";
    memory.tables.radar_subscriptions[0]!.cooldown_until = null;
    const oddTransport = new MockAisTransport(mockState());
    oddTransport.getDays = async () => {
      throw "boom";
    };
    const odd = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: oddTransport,
      rng: () => 0,
    });
    expect(odd.status).toBe("cooldown");
  });

  it("moves a transient AIS failure into cooldown", async () => {
    const transport = new MockAisTransport(mockState());
    transport.getDays = async () => {
      throw new AisTransientError("ais down");
    };
    const result = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport, rng: () => 0 });
    expect(result.status).toBe("cooldown");
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("cooldown");
  });
});
