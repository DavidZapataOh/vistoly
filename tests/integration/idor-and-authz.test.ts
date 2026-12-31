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
const OTHER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const FOREIGN_TRAVELER = "c1111111-1111-1111-1111-111111111111";
const FOREIGN_GROUP = "d1111111-1111-1111-1111-111111111111";

function authed(userId = USER) {
  getClaims.mockResolvedValue({
    data: { claims: { sub: userId, email: `${userId}@example.com` } },
    error: null,
  });
}

describe("authorization and IDOR guards", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [
        { id: USER, email: "ana@example.com" },
        { id: OTHER, email: "otra@example.com" },
      ],
    });
    seedPersonalConsent(memoryRef.current, USER);
    seedPersonalConsent(memoryRef.current, OTHER);
    memoryRef.current.tables.travelers.push({
      id: FOREIGN_TRAVELER,
      owner_id: OTHER,
      dek_wrapped: "wrapped",
      dek_provider: "env",
      dek_version: 1,
      keep_vault: false,
      deleted_at: null,
    });
    memoryRef.current.tables.travel_groups.push({
      id: FOREIGN_GROUP,
      owner_id: OTHER,
      agency_id: null,
      attributed_at: null,
      radar_paid_at: null,
      created_at: new Date().toISOString(),
    });
    memoryRef.current.tables.group_members.push({
      group_id: FOREIGN_GROUP,
      traveler_id: FOREIGN_TRAVELER,
      role: "titular",
      is_minor: false,
    });
    authed();
  });

  it("rejects anonymous and missing sessions on journey APIs", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const checkout = await import("@/app/api/checkout/route");
    expect((await checkout.GET()).status).toBe(401);

    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, is_anonymous: true } },
      error: null,
    });
    const radar = await import("@/app/api/radar/route");
    const anonymous = await radar.GET();
    expect(anonymous.status).toBe(401);
    expect(((await anonymous.json()) as { error: string }).error).toBe("Cuenta requerida");
  });

  it("does not quote or charge another owner's group", async () => {
    const quote = await import("@/app/api/checkout/quote/route");
    const quoted = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: FOREIGN_GROUP }),
      }),
    );
    expect(quoted.status).toBe(404);

    process.env.BOLD_ALLOW_LOCAL_SIMULATION = "true";
    process.env.NODE_ENV = "test";
    const checkout = await import("@/app/api/checkout/route");
    const paid = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: FOREIGN_GROUP }),
      }),
    );
    expect(paid.status).toBe(404);
    expect(memoryRef.current?.tables.orders).toHaveLength(0);
  });

  it("rejects a malformed checkout group id before touching orders", async () => {
    const checkout = await import("@/app/api/checkout/route");
    const response = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: "not-a-uuid" }),
      }),
    );
    expect(response.status).toBe(400);
    expect(memoryRef.current?.tables.orders).toHaveLength(0);
  });

  it("does not save answers or generate a PDF for another traveler", async () => {
    const answers = await import("@/app/api/expediente/[travelerId]/answers/route");
    const saved = await answers.PUT(
      new Request(`http://localhost/api/expediente/${FOREIGN_TRAVELER}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "Hack" } }),
      }),
      { params: Promise.resolve({ travelerId: FOREIGN_TRAVELER }) },
    );
    expect(saved.status).toBeGreaterThanOrEqual(403);

    const pdf = await import("@/app/api/ds160/[travelerId]/pdf/route");
    const generated = await pdf.GET(new Request("http://localhost/pdf"), {
      params: Promise.resolve({ travelerId: FOREIGN_TRAVELER }),
    });
    expect(generated.status).toBeGreaterThanOrEqual(403);
  });

  it("requires personal-data consent before quoting checkout", async () => {
    memoryRef.current!.tables.consent_logs = [];
    const quote = await import("@/app/api/checkout/quote/route");
    const quoted = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: FOREIGN_GROUP }),
      }),
    );
    expect(quoted.status).toBe(403);
    expect(((await quoted.json()) as { error: string }).error).toBe("consent_required");
  });

  it("rejects cron calls without the bearer secret", async () => {
    process.env.CRON_SECRET = "cron-secret";
    const jobs = await import("@/app/api/cron/jobs/route");
    const denied = await jobs.GET(new Request("http://localhost/api/cron/jobs"));
    expect(denied.status).toBe(401);
  });
});
