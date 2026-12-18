import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const hasCurrentSensitiveConsent = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: vi.fn() }),
}));

vi.mock("@/lib/vault/sensitive-consent", () => ({
  hasCurrentSensitiveConsent,
}));

describe("POST /api/vault/passport", () => {
  beforeEach(() => {
    getClaims.mockReset();
    hasCurrentSensitiveConsent.mockReset();
  });

  it("returns 401 when the request has no authenticated session", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(response.status).toBe(401);
    expect(hasCurrentSensitiveConsent).not.toHaveBeenCalled();
  });

  it("returns 401 before parsing malformed JSON when the session is missing", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
    );
    expect(response.status).toBe(401);
    expect(hasCurrentSensitiveConsent).not.toHaveBeenCalled();
  });

  it("returns 403 when sensitive consent is missing or revoked", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" } },
      error: null,
    });
    hasCurrentSensitiveConsent.mockResolvedValue(false);
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelerId: "a1111111-1111-1111-1111-111111111111",
          source: "manual",
          fields: {},
          checksPassed: false,
        }),
      }),
    );
    expect(response.status).toBe(403);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toMatch(/datos sensibles/i);
    expect(payload.error).toMatch(/mano/i);
  });
});
