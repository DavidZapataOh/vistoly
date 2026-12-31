import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readCurrentAppointmentDate, runRadarTick, submitPendingReschedule } from "@/lib/ais-radar/engine";
import { MockAisTransport } from "@/lib/ais-radar/transport";
import { AisSessionExpiredError } from "@/lib/ais-radar/types";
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
    consulateDays: [] as Array<{ date: string; business_day: boolean }>,
    consulateTimes: {} as Record<string, { available_times: string[]; business_times: string[] }>,
    ascDays: [] as Array<{ date: string; business_day: boolean }>,
    ascTimes: {} as Record<string, { available_times: string[]; business_times: string[] }>,
    confirmedDate: "2026-08-20",
    confirmedTime: "09:00",
    confirmedAscDate: "2026-08-19",
    confirmedAscTime: "07:00",
    vanishOnConfirm: false,
    failReschedule: false,
  };
}

describe("radar session retry", () => {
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
      cooldown_until: null,
      pending_slot_date: "2026-05-12",
      pending_slot_time: "08:15",
      pending_asc_date: null,
      pending_asc_time: null,
    });
  });

  it("relogs in after an expired session and cools down when the login budget is gone", async () => {
    const transport = new MockAisTransport(mockState());
    let calls = 0;
    const original = transport.getDays.bind(transport);
    transport.getDays = async (input) => {
      calls += 1;
      if (calls === 1) throw new AisSessionExpiredError("expired");
      return original(input);
    };
    const retried = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport, rng: () => 0 });
    expect(retried.reason).toBe("empty");

    memory.tables.radar_subscriptions[0]!.logins_last_24h = 2;
    memory.tables.radar_subscriptions[0]!.ais_session_enc = encryptRadarSecret(
      "mock-yatri-session",
      await ownerDek(asAdminClient(memory) as never, USER),
    );
    const blocked = new MockAisTransport(mockState());
    blocked.getDays = async () => {
      throw new AisSessionExpiredError("expired");
    };
    const cooled = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport: blocked, rng: () => 0 });
    expect(cooled).toMatchObject({ status: "cooldown", reason: "login_budget" });
  });

  it("falls back to table counts when the fleet RPC fails", async () => {
    const admin = asAdminClient(memory) as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
    };
    const original = admin.rpc.bind(admin);
    admin.rpc = async (fn, args) => {
      if (fn === "radar_fleet_counts") return { data: null, error: { message: "rpc down" } };
      return original(fn, args);
    };
    const result = await runRadarTick(admin as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });
    expect(result.reason).toBe("empty");
  });

  it("re-reads the confirmed appointment after a session expiry and rejects a missing pending slot", async () => {
    const transport = new MockAisTransport(mockState());
    let reads = 0;
    const original = transport.readConfirmedAppointment.bind(transport);
    transport.readConfirmedAppointment = async (input) => {
      reads += 1;
      if (reads === 1) throw new AisSessionExpiredError("expired");
      return original(input);
    };
    const date = await readCurrentAppointmentDate(
      asAdminClient(memory) as never,
      memory.tables.radar_subscriptions[0] as never,
      transport,
    );
    expect(date).toBe("2026-08-20");

    await expect(
      submitPendingReschedule(
        asAdminClient(memory) as never,
        { ...memory.tables.radar_subscriptions[0], pending_slot_date: null, pending_slot_time: null } as never,
        transport,
      ),
    ).rejects.toThrow("No pending slot");

    let submits = 0;
    const submitTransport = new MockAisTransport(mockState());
    const submitOriginal = submitTransport.submitReschedule.bind(submitTransport);
    submitTransport.submitReschedule = async (input) => {
      submits += 1;
      if (submits === 1) throw new AisSessionExpiredError("expired");
      return submitOriginal(input);
    };
    await submitPendingReschedule(
      asAdminClient(memory) as never,
      memory.tables.radar_subscriptions[0] as never,
      submitTransport,
    );
    expect(submits).toBe(2);
  });
});
