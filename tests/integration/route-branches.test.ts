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
const GROUP = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function authed() {
  getClaims.mockResolvedValue({
    data: { claims: { sub: USER, email: "ana@example.com" } },
    error: null,
  });
}

describe("route validation and authorization branches", () => {
  beforeEach(() => {
    getClaims.mockReset();
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    process.env.CRON_SECRET = "cron-secret";
    delete process.env.BOLD_IDENTITY_KEY;
  });

  it("rejects a quote with a missing, invalid, or foreign group", async () => {
    const { POST } = await import("@/app/api/checkout/quote/route");
    const invalidJson = await POST(new Request("http://localhost/api/checkout/quote", { method: "POST", body: "{" }));
    expect(invalidJson.status).toBe(400);

    const missing = await POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(missing.status).toBe(400);

    const badId = await POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: "not-a-uuid" }),
      }),
    );
    expect(badId.status).toBe(400);
    await expect(badId.json()).resolves.toEqual({ error: "groupId inválido" });

    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const signedOut = await POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GROUP }),
      }),
    );
    expect(signedOut.status).toBe(401);

    authed();
    seedPersonalConsent(memoryRef.current!, USER);
    const foreign = await POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GROUP }),
      }),
    );
    expect(foreign.status).toBe(404);
  });

  it("rejects an empty group quote and quotes a ready titular", async () => {
    authed();
    seedPersonalConsent(memoryRef.current!, USER);
    memoryRef.current!.tables.travel_groups.push({ id: GROUP, owner_id: USER });
    const { POST } = await import("@/app/api/checkout/quote/route");
    const empty = await POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GROUP }),
      }),
    );
    expect(empty.status).toBe(400);

    const travelerId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    memoryRef.current!.tables.group_members.push({
      group_id: GROUP,
      traveler_id: travelerId,
      role: "titular",
      is_minor: false,
    });
    memoryRef.current!.tables.applications.push({
      id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
      traveler_id: travelerId,
      group_id: GROUP,
      status: "expediente",
    });
    const pending = await POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GROUP }),
      }),
    );
    expect(pending.status).toBe(409);
  });

  it("rejects consent posts with an invalid body, purpose, or grant flag", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const invalid = await POST(new Request("http://localhost/api/consent", { method: "POST", body: "{" }));
    expect(invalid.status).toBe(400);
    const purpose = await POST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "nope", granted: true }),
      }),
    );
    expect(purpose.status).toBe(400);
    const granted = await POST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "datos_personales", granted: "yes" }),
      }),
    );
    expect(granted.status).toBe(400);
  });

  it("requires personal consent before reading the radar", async () => {
    authed();
    const { GET } = await import("@/app/api/radar/route");
    const denied = await GET();
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toEqual({ error: "consent_required" });

    seedPersonalConsent(memoryRef.current!, USER);
    const allowed = await GET();
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as Record<string, unknown>;
    expect(body.ais_password_enc).toBeUndefined();
  });

  it("skips payment reconcile when Bold is not configured", async () => {
    const { GET } = await import("@/app/api/cron/reconcile-payments/route");
    const response = await GET(
      new Request("http://localhost/api/cron/reconcile-payments", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ skipped: true, reason: "bold_unconfigured" });
  });
});
