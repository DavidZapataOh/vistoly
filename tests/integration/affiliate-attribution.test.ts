import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  attributeGroupIfNeeded,
  commissionCop,
  REFERRAL_COOKIE,
  REFERRAL_MAX_AGE_SECONDS,
  signReferralCode,
  verifyReferralCookie,
} from "@/lib/agencies/attribution";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

const GROUP = "a2222222-2222-2222-2222-222222222222";
const AGENCY = "a4444444-4444-4444-4444-444444444444";

describe("affiliate attribution", () => {
  beforeEach(() => {
    process.env.AFFILIATE_COOKIE_SECRET = "vistoly-test-affiliate-secret";
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    memoryRef.current = createMemoryAdmin();
    memoryRef.current.tables.agencies.push({
      id: AGENCY,
      name: "Viajes Andes",
      rnt_number: "123456",
      referral_code: "ANDES01",
      commission_rate_bps: 2000,
      brand_accent_hex: null,
      status: "active",
      created_at: new Date().toISOString(),
    });
    memoryRef.current.tables.travel_groups.push({
      id: GROUP,
      owner_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      agency_id: null,
      attributed_at: null,
      radar_paid_at: null,
      created_at: new Date().toISOString(),
    });
  });

  it("sets a 90-day HttpOnly cookie for a valid referral and redirects to the scanner", async () => {
    const { GET } = await import("@/app/a/[codigo]/route");
    const response = await GET(new Request("http://localhost/a/ANDES01"), {
      params: Promise.resolve({ codigo: "ANDES01" }),
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost/escaner");
    const cookie = response.cookies.get(REFERRAL_COOKIE);
    expect(cookie?.value).toBe(signReferralCode("ANDES01"));
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");
    expect(cookie?.maxAge).toBe(REFERRAL_MAX_AGE_SECONDS);
    expect(verifyReferralCookie(cookie?.value)).toBe("ANDES01");
  });

  it("redirects unknown codes home without setting a cookie", async () => {
    const { GET } = await import("@/app/a/[codigo]/route");
    const response = await GET(new Request("http://localhost/a/NOPE99"), {
      params: Promise.resolve({ codigo: "NOPE99" }),
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost/");
    expect(response.cookies.get(REFERRAL_COOKIE)).toBeUndefined();
  });

  it("records group attribution once and never overwrites it", async () => {
    const admin = asAdminClient(memoryRef.current!);
    const first = await attributeGroupIfNeeded(admin as never, GROUP, signReferralCode("ANDES01"));
    expect(first.attributed).toBe(true);
    expect(memoryRef.current?.tables.travel_groups[0]?.agency_id).toBe(AGENCY);

    memoryRef.current!.tables.agencies.push({
      id: "b4444444-4444-4444-4444-444444444444",
      name: "Otra",
      rnt_number: "999999",
      referral_code: "OTRA99",
      commission_rate_bps: 2000,
      status: "active",
      created_at: new Date().toISOString(),
    });
    const second = await attributeGroupIfNeeded(admin as never, GROUP, signReferralCode("OTRA99"));
    expect(second.attributed).toBe(false);
    expect(memoryRef.current?.tables.travel_groups[0]?.agency_id).toBe(AGENCY);
  });

  it("does not attribute a group to an agency owned by the same traveler", async () => {
    memoryRef.current!.tables.agency_members.push({
      agency_id: AGENCY,
      user_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      role: "owner",
    });
    const admin = asAdminClient(memoryRef.current!);
    const result = await attributeGroupIfNeeded(admin as never, GROUP, signReferralCode("ANDES01"));
    expect(result).toMatchObject({ attributed: false, selfReferral: true });
    expect(memoryRef.current?.tables.travel_groups[0]?.agency_id).toBeNull();
  });

  it("records an idempotent commission when a paid order belongs to an attributed group", async () => {
    memoryRef.current!.tables.travel_groups[0]!.agency_id = AGENCY;
    const orderId = "o5555555-5555-5555-5555-555555555555";
    memoryRef.current!.tables.orders.push({
      id: orderId,
      group_id: GROUP,
      kind: "ds160",
      amount_cop: 199000,
      people_count: 1,
      reference: "vis_test",
      status: "pendiente",
    });
    const admin = asAdminClient(memoryRef.current!);
    await admin.rpc("mark_order_paid", {
      p_order_id: orderId,
      p_provider_tx_id: "tx-1",
      p_amount_in_cents: 19900000,
      p_raw_event_id: "evt-1",
    });
    await admin.rpc("mark_order_paid", {
      p_order_id: orderId,
      p_provider_tx_id: "tx-1",
      p_amount_in_cents: 19900000,
      p_raw_event_id: "evt-1",
    });
    expect(memoryRef.current?.tables.agency_commissions).toHaveLength(1);
    expect(memoryRef.current?.tables.agency_commissions[0]?.commission_rate_bps).toBe(2000);
    expect(memoryRef.current?.tables.agency_commissions[0]?.commission_cop).toBe(commissionCop(199000, 2000));
    expect(memoryRef.current?.tables.agency_commissions[0]?.commission_cop).toBe(39800);
  });
});
