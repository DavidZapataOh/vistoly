import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { runRadarTick } from "@/lib/ais-radar/engine";
import { activateRadar, confirmRadarSlot, patchRadar } from "@/lib/ais-radar/service";
import { MockAisTransport, type AisTransport } from "@/lib/ais-radar/transport";
import { AisSessionExpiredError, AisTransientError } from "@/lib/ais-radar/types";
import { encryptRadarSecret, ownerDek } from "@/lib/ais-radar/vault";
import { hashPhone } from "@/lib/messaging/whatsapp";
import { cryptoShredAccount } from "@/lib/vault/delete-account";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const GROUP = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TRAVELER = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const SUB = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const APP = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const NOW = new Date("2026-12-14T15:00:00.000Z");

function mockState(overrides: Partial<MockAisTransport["state"]> = {}) {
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
    ...overrides,
  };
}

describe("phase 3 review fixes", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(async () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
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
      applications: [{ id: APP, group_id: GROUP, traveler_id: TRAVELER, status: "ds160_listo" }],
    });
    memory.tables.travel_groups.push({
      id: GROUP,
      owner_id: USER,
      radar_paid_at: null,
      created_at: NOW.toISOString(),
    });
    const admin = asAdminClient(memory);
    const dek = await ownerDek(admin as never, USER);
    memory.tables.radar_subscriptions.push({
      id: SUB,
      group_id: GROUP,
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
      ais_session_enc: encryptRadarSecret("stale-cookie", dek),
      checks_last_24h: 0,
      logins_last_24h: 0,
      consecutive_empty_count: 0,
    });
  });

  it("does not unlock DS-160 when a radar order is marked paid", async () => {
    memory.tables.orders.push({
      id: "11111111-1111-1111-1111-111111111111",
      group_id: GROUP,
      kind: "radar",
      status: "pendiente",
      amount_cop: 100000,
    });
    const paid = await asAdminClient(memory).rpc("mark_order_paid", {
      p_order_id: "11111111-1111-1111-1111-111111111111",
      p_provider_tx_id: "tx-radar",
      p_amount_in_cents: 10_000_000,
      p_raw_event_id: "evt-radar",
    });
    expect(paid.data).toBe("paid");
    expect(memory.tables.applications[0]?.status).toBe("ds160_listo");
    expect(memory.tables.travel_groups[0]?.radar_paid_at).toBeTruthy();
  });

  it("still unlocks DS-160 when a ds160 order is marked paid", async () => {
    memory.tables.orders.push({
      id: "22222222-2222-2222-2222-222222222222",
      group_id: GROUP,
      kind: "ds160",
      status: "pendiente",
      amount_cop: 100000,
    });
    await asAdminClient(memory).rpc("mark_order_paid", {
      p_order_id: "22222222-2222-2222-2222-222222222222",
      p_provider_tx_id: "tx-ds160",
      p_amount_in_cents: 10_000_000,
      p_raw_event_id: "evt-ds160",
    });
    expect(memory.tables.applications[0]?.status).toBe("pagado");
  });

  it("renews an expired AIS session once and retries the tick", async () => {
    const inner = new MockAisTransport(mockState());
    const transport: AisTransport = {
      login: (input) => inner.login(input),
      getDays: async (input) => {
        if (input.sessionCookie === "stale-cookie") {
          throw new AisSessionExpiredError("AIS session expired");
        }
        return inner.getDays(input);
      },
      getTimes: (input) => inner.getTimes(input),
      getAppointmentPage: (input) => inner.getAppointmentPage(input),
      submitReschedule: (input) => inner.submitReschedule(input),
      readConfirmedAppointment: (input) => inner.readConfirmedAppointment(input),
    };

    const result = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport, rng: () => 0 });
    expect(result.status).toBe("active");
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("active");
    expect(memory.tables.radar_subscriptions[0]?.logins_last_24h).toBe(1);
    expect(memory.tables.radar_subscriptions[0]?.ais_session_enc).toBeTruthy();
  });

  it("keeps transient AIS failures in cooldown instead of a permanent error", async () => {
    const inner = new MockAisTransport(mockState());
    const transport: AisTransport = {
      login: (input) => inner.login(input),
      getDays: async () => {
        throw new AisTransientError("AIS timeout");
      },
      getTimes: (input) => inner.getTimes(input),
      getAppointmentPage: (input) => inner.getAppointmentPage(input),
      submitReschedule: (input) => inner.submitReschedule(input),
      readConfirmedAppointment: (input) => inner.readConfirmedAppointment(input),
    };
    memory.tables.radar_subscriptions[0]!.ais_session_enc = encryptRadarSecret(
      "mock-yatri-session",
      await ownerDek(asAdminClient(memory) as never, USER),
    );
    const result = await runRadarTick(asAdminClient(memory) as never, SUB, { now: NOW, transport, rng: () => 0 });
    expect(result.status).toBe("cooldown");
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("cooldown");
    expect(memory.tables.radar_subscriptions[0]?.next_check_at).toBeTruthy();
  });

  it("reserves error for hard credential failures and lets the owner retry", async () => {
    memory.tables.radar_subscriptions[0]!.ais_session_enc = null;
    memory.tables.radar_subscriptions[0]!.ais_password_enc = encryptRadarSecret(
      "wrong",
      await ownerDek(asAdminClient(memory) as never, USER),
    );
    const result = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });
    expect(result.status).toBe("error");
    memory.tables.consent_logs.push({
      id: "c-mandate",
      subject_id: USER,
      purpose: "radar_mandato",
      granted: true,
      text_version: "radar_mandato_v1",
      created_at: NOW.toISOString(),
    });
    const retried = await patchRadar(asAdminClient(memory) as never, USER, { action: "retry" });
    expect(retried.ok).toBe(true);
    if (!retried.ok) throw new Error("expected retry");
    expect(retried.subscription.status).toBe("active");
  });

  it("stores an encrypted WhatsApp phone and exact hash on activation", async () => {
    memory.tables.radar_subscriptions = [];
    const result = await activateRadar(
      asAdminClient(memory) as never,
      USER,
      {
        mandateAccepted: true,
        aisEmail: "radar@example.com",
        aisPassword: "secret",
        scheduleId: "12345",
        currentAppointmentDate: "2026-08-20",
        targetMinDate: "2026-04-01",
        targetMaxDate: "2026-07-01",
        whatsappPhone: "+57 300 111 2233",
      },
      "127.0.0.1",
    );
    expect(result.ok).toBe(true);
    expect(memory.tables.profiles[0]?.phone_hash).toBe(hashPhone("+573001112233"));
    expect(memory.tables.profiles[0]?.phone_enc).toBeTruthy();
    expect(String(memory.tables.profiles[0]?.phone_enc)).not.toContain("573001112233");
  });

  it("rejects confirmation when the pending slot expired", async () => {
    memory.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    memory.tables.radar_subscriptions[0]!.pending_slot_date = "2026-05-10";
    memory.tables.radar_subscriptions[0]!.pending_expires_at = "2026-12-14T14:00:00.000Z";
    const result = await confirmRadarSlot(asAdminClient(memory) as never, USER, "confirm_slot");
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected expiry");
    expect(result.status).toBe(410);
    expect(result.error).toMatch(/expiró/);
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("active");
    expect(memory.tables.radar_subscriptions[0]?.pending_slot_date).toBeNull();
  });

  it("resets logins_last_24h when the 24h window rolls over without a new login", async () => {
    memory.tables.radar_subscriptions[0]!.ais_session_enc = encryptRadarSecret(
      "mock-yatri-session",
      await ownerDek(asAdminClient(memory) as never, USER),
    );
    memory.tables.radar_subscriptions[0]!.checks_last_24h = 12;
    memory.tables.radar_subscriptions[0]!.logins_last_24h = 2;
    memory.tables.radar_subscriptions[0]!.last_checked_at = "2026-12-13T14:00:00.000Z";
    const result = await runRadarTick(asAdminClient(memory) as never, SUB, {
      now: NOW,
      transport: new MockAisTransport(mockState()),
      rng: () => 0,
    });
    expect(result.status).toBe("active");
    expect(memory.tables.radar_subscriptions[0]?.checks_last_24h).toBe(1);
    expect(memory.tables.radar_subscriptions[0]?.logins_last_24h).toBe(0);
  });

  it("revokes radar credentials when the account is deleted", async () => {
    await cryptoShredAccount(asAdminClient(memory) as never, USER);
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("revoked");
    expect(memory.tables.radar_subscriptions[0]?.ais_email_enc).toBeNull();
    expect(memory.tables.radar_subscriptions[0]?.ais_password_enc).toBeNull();
    expect(memory.tables.radar_subscriptions[0]?.ais_session_enc).toBeNull();
    expect(memory.tables.profiles[0]?.phone_enc).toBeNull();
    expect(memory.tables.profiles[0]?.phone_hash).toBeNull();
  });
});
