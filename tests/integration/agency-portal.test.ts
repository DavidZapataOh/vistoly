import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { assertZeroPiiProgress, clientCodeForGroup, loadAgencyPortal, onboardAgency, updateAgencyProfile } from "@/lib/agencies/portal";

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

const USER_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function authed(userId: string) {
  getClaims.mockResolvedValue({
    data: { claims: { sub: userId, email: `${userId}@example.com` } },
    error: null,
  });
}

describe("agency portal", () => {
  beforeEach(() => {
    getClaims.mockReset();
    memoryRef.current = createMemoryAdmin({
      profiles: [
        { id: USER_A, email: "a@example.com" },
        { id: USER_B, email: "b@example.com" },
      ],
    });
  });

  it("rejects incomplete agency onboarding before writing a row", async () => {
    const admin = asAdminClient(memoryRef.current!) as never;
    await expect(onboardAgency(admin, USER_A, "a@example.com", { name: "X", rntNumber: "1234" })).resolves.toMatchObject({
      ok: false,
      status: 400,
    });
    await expect(
      onboardAgency(admin, USER_A, "a@example.com", { name: "Viajes Andes", rntNumber: "12345", referralCode: "!!" }),
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      onboardAgency(admin, USER_A, "a@example.com", {
        name: "Viajes Andes",
        rntNumber: "12345",
        brandAccentHex: "blue",
      }),
    ).resolves.toMatchObject({ ok: false, status: 400 });
    expect(memoryRef.current!.tables.agencies).toHaveLength(0);
  });

  it("onboards an agency after RNT validation", async () => {
    authed(USER_A);
    const { POST } = await import("@/app/api/agency/route");
    const denied = await POST(
      new Request("http://localhost/api/agency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Viajes Andes", rntNumber: "12" }),
      }),
    );
    expect(denied.status).toBe(400);

    const created = await POST(
      new Request("http://localhost/api/agency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Viajes Andes", rntNumber: "123456", referralCode: "ANDES01" }),
      }),
    );
    expect(created.status).toBe(200);
    const body = (await created.json()) as {
      needsOnboarding: boolean;
      agency: { referralCode: string; rntNumber: string; commissionRateBps: number };
    };
    expect(body.needsOnboarding).toBe(false);
    expect(body.agency.referralCode).toBe("ANDES01");
    expect(body.agency.rntNumber).toBe("123456");
    expect(body.agency.commissionRateBps).toBe(2000);
    expect(memoryRef.current?.tables.agencies[0]?.commission_rate_bps).toBe(2000);
  });

  it("returns a zero-PII progress shape and isolates agencies", async () => {
    authed(USER_A);
    const agencyApi = await import("@/app/api/agency/route");
    await agencyApi.POST(
      new Request("http://localhost/api/agency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Agencia A", rntNumber: "111111", referralCode: "AGENCIAA" }),
      }),
    );
    const agencyA = memoryRef.current!.tables.agencies[0]!;
    const groupId = "a2222222-2222-2222-2222-222222222222";
    memoryRef.current!.tables.travel_groups.push({
      id: groupId,
      owner_id: USER_A,
      agency_id: agencyA.id,
      attributed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });
    memoryRef.current!.tables.group_members.push({
      group_id: groupId,
      traveler_id: "t1",
      role: "titular",
      is_minor: false,
    });
    memoryRef.current!.tables.applications.push({
      id: "app-1",
      traveler_id: "t1",
      group_id: groupId,
      status: "expediente",
      ds160_progress: { chapters_done: 3, chapters_total: 10 },
      last_activity_at: new Date().toISOString(),
    });

    const portalA = (await (await agencyApi.GET(new Request("http://localhost/api/agency"))).json()) as {
      clients: Array<Record<string, unknown>>;
    };
    expect(portalA.clients).toHaveLength(1);
    expect(portalA.clients[0]?.clientCode).toBe(clientCodeForGroup(groupId));
    expect(JSON.stringify(portalA.clients)).not.toMatch(/email|passport|givenNames|surnames|Laura/i);
    expect(
      assertZeroPiiProgress({
        agency_id: agencyA.id,
        group_id: groupId,
        client_code: clientCodeForGroup(groupId),
        people_count: 1,
        stage: "expediente",
        completion_percent: 30,
        ds160_paid: false,
        radar_status: "none",
        attributed_at: null,
        last_activity_at: null,
      }),
    ).toBe(true);

    authed(USER_B);
    await agencyApi.POST(
      new Request("http://localhost/api/agency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Agencia B", rntNumber: "222222", referralCode: "AGENCIAB" }),
      }),
    );
    const portalB = (await (await agencyApi.GET(new Request("http://localhost/api/agency"))).json()) as {
      clients: unknown[];
      agency: { referralCode: string };
    };
    expect(portalB.agency.referralCode).toBe("AGENCIAB");
    expect(portalB.clients).toHaveLength(0);
  });
});

describe("agency onboarding rules", () => {
  it("rejects invalid onboarding and registers a valid agency", async () => {
    const memory = createMemoryAdmin({ profiles: [{ id: USER_A, email: "agencia@example.com" }] });
    const admin = asAdminClient(memory) as never;

    const empty = await loadAgencyPortal(admin, USER_A, "https://vistoly.test");
    expect(empty.ok).toBe(true);
    if (empty.ok) expect(empty.needsOnboarding).toBe(true);

    await expect(
      onboardAgency(admin, USER_A, "agencia@example.com", { name: "A", rntNumber: "1234" }),
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      onboardAgency(admin, USER_A, "agencia@example.com", { name: "Viajes Andes", rntNumber: "12" }),
    ).resolves.toMatchObject({ ok: false, status: 400 });

    const created = await onboardAgency(admin, USER_A, "agencia@example.com", {
      name: "Viajes Andes",
      rntNumber: "12345",
      referralCode: "ANDES1",
      brandAccentHex: "#112233",
    });
    expect(created.ok).toBe(true);
    expect(memory.tables.agencies).toHaveLength(1);

    const again = await onboardAgency(admin, USER_A, "agencia@example.com", {
      name: "Otra",
      rntNumber: "99999",
    });
    expect(again).toMatchObject({ ok: false, status: 409 });

    const updated = await updateAgencyProfile(admin, USER_A, { name: "Viajes Andes SAS" });
    expect(updated.ok).toBe(true);
    expect(memory.tables.agencies[0]?.name).toBe("Viajes Andes SAS");

    await expect(updateAgencyProfile(admin, USER_A, { name: "X" })).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(updateAgencyProfile(admin, USER_A, { brandAccentHex: "red" })).resolves.toMatchObject({
      ok: false,
      status: 400,
    });
    await expect(updateAgencyProfile(admin, USER_B, { name: "Otra agencia" })).resolves.toMatchObject({
      ok: false,
      status: 404,
    });

    const agencyId = memory.tables.agencies[0]?.id as string;
    memory.tables.travel_groups.push({
      id: "group-client",
      owner_id: USER_B,
      agency_id: agencyId,
      attributed_at: "2026-12-01T00:00:00.000Z",
      radar_paid_at: null,
      created_at: "2026-12-01T00:00:00.000Z",
    });
    memory.tables.group_members.push({
      group_id: "group-client",
      traveler_id: "traveler-client",
      role: "titular",
    });
    memory.tables.applications.push({
      id: "app-client",
      group_id: "group-client",
      traveler_id: "traveler-client",
      status: "expediente",
      ds160_progress: { chapters_done: 5, chapters_total: 10 },
      last_activity_at: "2026-12-10T00:00:00.000Z",
    });
    const portal = await loadAgencyPortal(admin, USER_A, "https://vistoly.test");
    expect(portal.ok).toBe(true);
    if (portal.ok && !portal.needsOnboarding) {
      expect(portal.clients).toHaveLength(1);
      expect(portal.clients[0]?.completionPercent).toBe(50);
      expect(portal.kpis.attributedClients).toBe(1);
    }

    memory.tables.agency_commissions.push(
      {
        id: "comm-1",
        agency_id: agencyId,
        order_id: "order-1",
        group_id: "group-client",
        order_amount_cop: 199000,
        commission_rate_bps: 2000,
        commission_cop: 39800,
        status: "pending",
        created_at: "2026-12-11T00:00:00.000Z",
      },
      {
        id: "comm-void",
        agency_id: agencyId,
        order_id: "order-2",
        group_id: "group-client",
        order_amount_cop: 199000,
        commission_rate_bps: 2000,
        commission_cop: 39800,
        status: "void",
        created_at: "2026-12-12T00:00:00.000Z",
      },
    );
    memory.tables.applications[memory.tables.applications.length - 1]!.status = "aprobada";
    const paidPortal = await loadAgencyPortal(admin, USER_A, "https://vistoly.test");
    expect(paidPortal.ok).toBe(true);
    if (paidPortal.ok && !paidPortal.needsOnboarding) {
      expect(paidPortal.kpis.commissionTotalCop).toBe(39800);
      expect(paidPortal.clients[0]?.stage).toBe("aprobada");
    }
  });
});
