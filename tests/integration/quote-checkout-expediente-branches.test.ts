import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
const OTHER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function authed(user = USER) {
  getClaims.mockResolvedValue({
    data: { claims: { sub: user, email: "ana@example.com" } },
    error: null,
  });
}

async function hub() {
  const { GET } = await import("@/app/api/expediente/route");
  return (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
    activeTravelerId: string;
  };
}

describe("quote, checkout, and expediente branches", () => {
  beforeEach(() => {
    getClaims.mockReset();
    authed();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    delete process.env.KMS_KEY_ID;
    delete process.env.BOLD_IDENTITY_KEY;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  it("rejects malformed quote requests and quotes a verified second attempt", async () => {
    const quote = await import("@/app/api/checkout/quote/route");
    expect((await quote.POST(new Request("http://localhost/api/checkout/quote", { method: "POST", body: "{" }))).status).toBe(400);
    expect(
      (
        await quote.POST(
          new Request("http://localhost/api/checkout/quote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await quote.POST(
          new Request("http://localhost/api/checkout/quote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ groupId: "nope" }),
          }),
        )
      ).status,
    ).toBe(400);

    const traveler = await hub();
    const groupId = memoryRef.current!.tables.travel_groups[0]?.id as string;
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    await PUT(
      new Request(`http://localhost/api/expediente/${traveler.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: traveler.activeTravelerId }) },
    );
    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: traveler.activeTravelerId }),
    });

    const previousId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    memoryRef.current!.tables.applications.push({
      id: previousId,
      traveler_id: traveler.activeTravelerId,
      group_id: groupId,
      status: "negada_214b",
      created_at: "2026-01-01T00:00:00.000Z",
    });
    const latest = memoryRef.current!.tables.applications.find((row) => row.id !== previousId && row.traveler_id === traveler.activeTravelerId);
    latest!.is_second_attempt = true;
    latest!.previous_application_id = previousId;

    const quoted = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, includeRadar: true }),
      }),
    );
    expect(quoted.status).toBe(200);
    const body = (await quoted.json()) as { serviceTotalCop: number; radarTotalCop: number };
    expect(body.serviceTotalCop).toBe(0);
    expect(body.radarTotalCop).toBeGreaterThan(0);

    authed(OTHER);
    seedPersonalConsent(memoryRef.current!, OTHER);
    const foreign = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId }),
      }),
    );
    expect(foreign.status).toBe(404);
  });

  it("reads checkout state and rejects a foreign group", async () => {
    await hub();
    const checkout = await import("@/app/api/checkout/route");
    const state = await checkout.GET();
    expect(state.status).toBe(200);

    const missing = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: "dddddddd-dddd-dddd-dddd-dddddddddddd" }),
      }),
    );
    expect(missing.status).toBe(404);

    getClaims.mockResolvedValue({ data: { claims: {} }, error: null });
    const anon = await checkout.GET();
    expect(anon.status).toBe(401);
  });

  it("adds a represented minor and refuses to remove the titular", async () => {
    const traveler = await hub();
    const { POST } = await import("@/app/api/grupo/members/route");
    const added = await POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: traveler.activeTravelerId,
          guardianConsent: true,
          givenNames: "Luis",
          surnames: "Pérez",
        }),
      }),
    );
    expect(added.status).toBe(200);
    expect(memoryRef.current!.tables.group_members).toHaveLength(2);

    const { DELETE } = await import("@/app/api/grupo/members/[memberId]/route");
    const removed = await DELETE(new Request("http://localhost/member", { method: "DELETE" }), {
      params: Promise.resolve({ memberId: traveler.activeTravelerId }),
    });
    expect(removed.status).toBe(400);

    const minorId = memoryRef.current!.tables.group_members.find((row) => row.role !== "titular")?.traveler_id as string;
    const dropped = await DELETE(new Request("http://localhost/member", { method: "DELETE" }), {
      params: Promise.resolve({ memberId: minorId }),
    });
    expect(dropped.status).toBe(200);
    expect(memoryRef.current!.tables.group_members).toHaveLength(1);
  });

  it("returns an unconfigured scan response when the vault key is missing", async () => {
    delete process.env.VAULT_MASTER_KEY_ENV;
    const { GET, POST } = await import("@/app/api/scan/answers/route");
    const read = await GET();
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toEqual({ answers: {} });
    const saved = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers: {
            purpose: "tourism",
            durationDays: 12,
            companion: "solo",
            occupation: "employed",
            tenure: "2y_5y",
            funding: "self",
            ties: ["work"],
            travelHistory: "none",
            visaHistory: "first",
          },
        }),
      }),
    );
    expect(saved.status).toBe(200);
    await expect(saved.json()).resolves.toMatchObject({ persisted: false, reason: "unconfigured" });
  });
});
