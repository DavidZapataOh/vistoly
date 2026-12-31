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

const ANSWERS = {
  purpose: "tourism",
  durationDays: 12,
  companion: "solo",
  occupation: "employed",
  tenure: "2y_5y",
  funding: "self",
  ties: ["work"],
  travelHistory: "none",
  visaHistory: "first",
};

describe("POST /api/scan/answers", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin();
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  it("rejects a malformed body and an invalid duration before writing", async () => {
    const { POST } = await import("@/app/api/scan/answers/route");
    const bad = await POST(new Request("http://localhost/api/scan/answers", { method: "POST", body: "{" }));
    expect(bad.status).toBe(400);
    const duration = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { durationDays: 200 } }),
      }),
    );
    expect(duration.status).toBe(400);
    expect(memoryRef.current!.tables.applications).toHaveLength(0);
  });

  it("does not persist answers until personal-data consent is granted", async () => {
    const { POST } = await import("@/app/api/scan/answers/route");
    const response = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: ANSWERS }),
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ persisted: false, reason: "consent_required" });
    expect(memoryRef.current!.tables.applications).toHaveLength(0);
  });

  it("encrypts a consented diagnosis and creates the titular workspace", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    const { POST } = await import("@/app/api/scan/answers/route");
    const response = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: ANSWERS }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { persisted: boolean; groupId: string };
    expect(body.persisted).toBe(true);
    expect(memoryRef.current!.tables.travel_groups.some((row) => row.id === body.groupId)).toBe(true);
    expect(memoryRef.current!.tables.applications).toHaveLength(1);
    expect(String(memoryRef.current!.tables.applications[0]?.answers_enc)).not.toContain("tourism");
  });
});
