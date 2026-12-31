import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: null }, error: null }),
    },
  }),
}));

describe("scan answers auth", () => {
  it("rejects a signed-out reader", async () => {
    const { GET } = await import("@/app/api/scan/answers/route");
    const response = await GET();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Sesión requerida" });
  });

  it("rejects a signed-out writer before storing answers", async () => {
    const { POST } = await import("@/app/api/scan/answers/route");
    const response = await POST(
      new Request("https://vistoly.test/api/scan/answers", {
        method: "POST",
        body: JSON.stringify({ answers: {} }),
      }),
    );
    expect(response.status).toBe(401);
  });
});
