import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

function authed() {
  getClaims.mockResolvedValue({
    data: { claims: { sub: USER, email: "ana@example.com" } },
    error: null,
  });
}

describe("Ley 1581 consent gates", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    authed();
  });

  it("refuses to store AIS credentials before personal-data consent", async () => {
    const { GET } = await import("@/app/api/expediente/route");
    seedPersonalConsent(memoryRef.current!, USER);
    await GET(new Request("http://localhost/api/expediente"));
    memoryRef.current!.tables.consent_logs = [];

    const radar = await import("@/app/api/radar/route");
    const denied = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateAccepted: true,
          aisEmail: "viajero@example.com",
          aisPassword: "secreto",
          scheduleId: "12345678",
          currentAppointmentDate: "2027-06-15",
          targetMinDate: "2027-01-10",
          targetMaxDate: "2027-05-01",
        }),
      }),
    );
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { error: string }).error).toBe("consent_required");
    expect(memoryRef.current?.tables.radar_subscriptions).toHaveLength(0);
  });

  it("refuses to remove a group member before personal-data consent", async () => {
    const { GET } = await import("@/app/api/expediente/route");
    seedPersonalConsent(memoryRef.current!, USER);
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const members = await import("@/app/api/grupo/members/route");
    const added = await members.POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: hub.activeTravelerId,
          guardianConsent: true,
        }),
      }),
    );
    const addedBody = (await added.json()) as { travelerId: string };
    expect(added.status).toBe(200);

    memoryRef.current!.tables.consent_logs = memoryRef.current!.tables.consent_logs.filter(
      (row) => row.purpose !== "datos_personales",
    );

    const remove = await import("@/app/api/grupo/members/[memberId]/route");
    const denied = await remove.DELETE(new Request("http://localhost/delete", { method: "DELETE" }), {
      params: Promise.resolve({ memberId: addedBody.travelerId }),
    });
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { error: string }).error).toBe("consent_required");
    expect(memoryRef.current?.tables.group_members.some((row) => row.traveler_id === addedBody.travelerId)).toBe(true);
  });
});
