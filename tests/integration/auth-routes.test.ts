import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims,
      signInWithOtp: async () => ({ error: null }),
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

describe("auth routes", () => {
  beforeEach(() => {
    getClaims.mockReset();
    memoryRef.current = createMemoryAdmin();
    process.env.CRON_SECRET = "cron-secret";
  });

  it("rejects a magic-link request with a bad body or email", async () => {
    const { POST } = await import("@/app/api/auth/magic-link/route");
    const badBody = await POST(new Request("http://localhost/api/auth/magic-link", { method: "POST", body: "{" }));
    expect(badBody.status).toBe(400);
    const badEmail = await POST(
      new Request("http://localhost/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "not-an-email" }),
      }),
    );
    expect(badEmail.status).toBe(400);
  });

  it("requires a session before sending a magic link", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { POST } = await import("@/app/api/auth/magic-link/route");
    const response = await POST(
      new Request("http://localhost/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "ana@example.com" }),
      }),
    );
    expect(response.status).toBe(401);
  });

  it("requires a session before choosing the post-sign-in destination", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { GET } = await import("@/app/api/auth/destination/route");
    const response = await GET(new Request("http://localhost/api/auth/destination?next=/expediente"));
    expect(response.status).toBe(401);
  });

  it("sends each person who enters to where they left off", async () => {
    const { GET } = await import("@/app/entrar/route");
    const enter = async (seed: Parameters<typeof createMemoryAdmin>[0], claims: object | null = { sub: "user-1" }) => {
      getClaims.mockResolvedValue({ data: { claims }, error: null });
      memoryRef.current = createMemoryAdmin(seed);
      const response = await GET();
      expect(response.headers.get("cache-control")).toContain("no-store");
      return response.headers.get("location");
    };
    const travelers = [{ id: "t-1", owner_id: "user-1", deleted_at: null }];
    const application = (extra: object) => [{ id: "a-1", traveler_id: "t-1", status: "escaner", answers_enc: null, ds160_enc: null, ...extra }];

    expect(await enter({}, null)).toBe("/cuenta?next=%2Fentrar");
    expect(await enter({}, { sub: "user-1", is_anonymous: true })).toBe("/cuenta?next=%2Fentrar");
    expect(await enter({})).toBe("/escaner");
    expect(await enter({ travelers, applications: application({}) })).toBe("/escaner");
    expect(await enter({ travelers, applications: application({ answers_enc: "x" }) })).toBe("/resultado");
    expect(await enter({ travelers, applications: application({ answers_enc: "x", ds160_enc: "x" }) })).toBe("/expediente");
    expect(
      await enter({ travelers, applications: application({}), members: [{ group_id: "g-1", traveler_id: "t-1", role: "acompanante" }] }),
    ).toBe("/expediente");
  });

  it("rejects the sequences cron without the bearer secret", async () => {
    const { GET } = await import("@/app/api/cron/sequences/route");
    const response = await GET(new Request("http://localhost/api/cron/sequences"));
    expect(response.status).toBe(401);
  });
});
