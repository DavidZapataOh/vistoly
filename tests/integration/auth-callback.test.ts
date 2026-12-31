import { beforeEach, describe, expect, it, vi } from "vitest";

const exchange = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: exchange,
      getClaims: async () => ({ data: { claims: null }, error: null }),
    },
  }),
}));

describe("auth callback", () => {
  beforeEach(() => {
    exchange.mockReset();
  });

  it("redirects a missing code to the account error page", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const response = await GET(new Request("https://vistoly.test/auth/callback"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/cuenta");
  });

  it("exchanges a valid code and continues to the requested path", async () => {
    exchange.mockResolvedValue({ error: null });
    const { GET } = await import("@/app/auth/callback/route");
    const response = await GET(new Request("https://vistoly.test/auth/callback?code=abc&next=/expediente"));
    expect(exchange).toHaveBeenCalledWith("abc");
    expect(response.headers.get("location")).toContain("/auth/continuar?next=%2Fexpediente");
  });

  it("sends an expired exchange back to the account error page", async () => {
    exchange.mockResolvedValue({
      error: { name: "AuthApiError", code: "otp_expired", message: "Email link is invalid or has expired" },
    });
    const { GET } = await import("@/app/auth/callback/route");
    const response = await GET(new Request("https://vistoly.test/auth/callback?code=old"));
    expect(response.headers.get("location")).toContain("/cuenta");
  });
});
