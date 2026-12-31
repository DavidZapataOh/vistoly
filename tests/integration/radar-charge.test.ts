import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { encryptRadarSecret, ownerDek } from "@/lib/ais-radar/vault";
import { loadRadarState } from "@/lib/ais-radar/service";
import { supersedePendingPaymentLinks } from "@/lib/payments/supersede-link";
import { MockAisTransport } from "@/lib/ais-radar/transport";
import { openRadarPayment, verifyAndChargeRadarReschedule } from "@/lib/payments/radar-charge";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const GROUP = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TRAVELER = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const SUB = "cccccccc-cccc-cccc-cccc-cccccccccccc";

describe("verified one-time radar charge", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(async () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    process.env.AIS_TRANSPORT_MODE = "mock";
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.KMS_KEY_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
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
      created_at: new Date().toISOString(),
    });
    memory.tables.group_members.push({
      group_id: GROUP,
      traveler_id: TRAVELER,
      role: "titular",
      is_minor: false,
    });
    const admin = asAdminClient(memory);
    const dek = await ownerDek(admin as never, USER);
    memory.tables.radar_subscriptions.push({
      id: SUB,
      group_id: GROUP,
      owner_id: USER,
      status: "awaiting_confirmation",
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
      pending_slot_date: "2026-05-10",
      pending_slot_time: "08:00",
      pending_asc_date: "2026-05-09",
      pending_asc_time: "07:00",
      checks_last_24h: 0,
      logins_last_24h: 0,
      consecutive_empty_count: 0,
    });
  });

  function transport(overrides: Partial<MockAisTransport["state"]> = {}) {
    return new MockAisTransport({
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
    });
  }

  it("creates zero orders and resumes the radar when the slot vanished", async () => {
    const result = await verifyAndChargeRadarReschedule({
      admin: asAdminClient(memory) as never,
      subscriptionId: SUB,
      transport: transport({ vanishOnConfirm: true }),
    });
    expect(result.status).toBe("resumed");
    expect(memory.tables.orders.filter((row) => row.kind === "radar")).toHaveLength(0);
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("active");
  });

  it("creates a single COP 100,000 Bold order after a verified earlier date", async () => {
    const result = await verifyAndChargeRadarReschedule({
      admin: asAdminClient(memory) as never,
      subscriptionId: SUB,
      transport: transport(),
    });
    expect(result.status).toBe("charge_created");
    if (result.status !== "charge_created") throw new Error("expected charge");
    expect(result.amountCop).toBe(100000);
    expect(result.checkoutUrl).toContain("http");
    const radarOrders = memory.tables.orders.filter((row) => row.kind === "radar");
    expect(radarOrders).toHaveLength(1);
    expect(radarOrders[0]?.amount_cop).toBe(100000);
    expect(radarOrders[0]?.provider).toBe("bold");
    expect(radarOrders[0]?.payment_link).toBeTruthy();
  });

  it("does not charge when the verified AIS date is earlier but not the pending slot", async () => {
    const result = await verifyAndChargeRadarReschedule({
      admin: asAdminClient(memory) as never,
      subscriptionId: SUB,
      transport: transport({ vanishOnConfirm: true, confirmedDate: "2026-05-01" }),
    });
    expect(result.status).toBe("resumed");
    expect(memory.tables.orders.filter((row) => row.kind === "radar")).toHaveLength(0);
  });

  it("reuses an existing pending Bold payment_link instead of creating another", async () => {
    memory.tables.orders.push({
      id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      group_id: GROUP,
      kind: "radar",
      amount_cop: 100000,
      people_count: 1,
      reference: "radar_existing",
      status: "pendiente",
      provider: "bold",
      payment_link: "LNK_SANDBOX_EXISTING",
    });
    const result = await verifyAndChargeRadarReschedule({
      admin: asAdminClient(memory) as never,
      subscriptionId: SUB,
      transport: transport(),
    });
    expect(result.status).toBe("charge_created");
    if (result.status !== "charge_created") throw new Error("expected charge");
    expect(result.paymentLink).toBe("LNK_SANDBOX_EXISTING");
    expect(memory.tables.orders.filter((row) => row.kind === "radar")).toHaveLength(1);
  });

  it("shows the earlier date and lets the owner open the pending charge from the radar", async () => {
    const admin = asAdminClient(memory) as never;
    expect(await openRadarPayment(admin, USER)).toMatchObject({ ok: false, status: 409 });

    const charge = await verifyAndChargeRadarReschedule({ admin, subscriptionId: SUB, transport: transport() });
    if (charge.status !== "charge_created") throw new Error("expected charge");

    const state = await loadRadarState(admin, USER);
    expect(state.previousAppointmentDate).toBe("2026-08-20");
    expect(state.subscription?.currentAppointmentDate).toBe("2026-05-10");
    expect(state.pendingPayment).toEqual({ amountCop: 100000 });

    expect(await openRadarPayment(admin, USER)).toEqual({ ok: true, checkoutUrl: charge.checkoutUrl });
    expect(memory.tables.orders.filter((row) => row.kind === "radar")).toHaveLength(1);

    memory.tables.travel_groups[0]!.radar_paid_at = new Date().toISOString();
    expect((await loadRadarState(admin, USER)).pendingPayment).toBeNull();
    expect(await openRadarPayment(admin, USER)).toMatchObject({ ok: false, status: 409 });
  });

  it("does not open another owner's radar charge", async () => {
    const admin = asAdminClient(memory) as never;
    await verifyAndChargeRadarReschedule({ admin, subscriptionId: SUB, transport: transport() });
    expect(await openRadarPayment(admin, "99999999-9999-9999-9999-999999999999")).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it("keeps the flat radar link when the group size changes, and restores a lost one on the same order", async () => {
    const admin = asAdminClient(memory) as never;
    await verifyAndChargeRadarReschedule({ admin, subscriptionId: SUB, transport: transport() });
    const order = () => memory.tables.orders.find((row) => row.kind === "radar")!;
    const link = order().payment_link;
    expect(link).toBeTruthy();
    await supersedePendingPaymentLinks(admin, GROUP);
    expect(order().payment_link).toBe(link);

    order().payment_link = null;
    expect(await openRadarPayment(admin, USER)).toMatchObject({ ok: true });
    expect(order().payment_link).toBeTruthy();
    expect(memory.tables.orders.filter((row) => row.kind === "radar")).toHaveLength(1);
  });

  it("does not charge again when the same group already paid for radar", async () => {
    const first = await verifyAndChargeRadarReschedule({
      admin: asAdminClient(memory) as never,
      subscriptionId: SUB,
      transport: transport(),
    });
    expect(first.status).toBe("charge_created");
    const order = memory.tables.orders.find((row) => row.kind === "radar");
    order!.status = "pagado";
    memory.tables.travel_groups[0]!.radar_paid_at = new Date().toISOString();

    memory.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    memory.tables.radar_subscriptions[0]!.current_appointment_date = "2026-05-10";
    memory.tables.radar_subscriptions[0]!.pending_slot_date = "2026-04-02";
    memory.tables.radar_subscriptions[0]!.pending_slot_time = "08:30";

    const second = await verifyAndChargeRadarReschedule({
      admin: asAdminClient(memory) as never,
      subscriptionId: SUB,
      transport: transport({ confirmedDate: "2026-05-10" }),
    });
    expect(second.status).toBe("already_paid");
    expect(memory.tables.orders.filter((row) => row.kind === "radar")).toHaveLength(1);
  });
});
