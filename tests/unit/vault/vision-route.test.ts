import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const hasCurrentSensitiveConsent = vi.fn();
const hasPersonalDataConsent = vi.fn();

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

vi.mock("@/lib/vault/personal-consent", () => ({
  hasPersonalDataConsent,
}));

describe("POST /api/vault/passport/vision", () => {
  beforeEach(() => {
    getClaims.mockReset();
    hasCurrentSensitiveConsent.mockReset();
    hasPersonalDataConsent.mockReset();
    hasPersonalDataConsent.mockResolvedValue(true);
    delete process.env.AI_GATEWAY_API_KEY;
  });

  it("returns 401 without a session", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { POST } = await import("@/app/api/vault/passport/vision/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport/vision", {
        method: "POST",
        body: JSON.stringify({ fallbackAccepted: true }),
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns 403 without personal-data consent", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" } }, error: null });
    hasPersonalDataConsent.mockResolvedValue(false);
    const { POST } = await import("@/app/api/vault/passport/vision/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fallbackAccepted: true, imageBase64: "abc" }),
      }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "consent_required" });
    expect(hasCurrentSensitiveConsent).not.toHaveBeenCalled();
  });

  it("returns 403 without sensitive consent", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" } }, error: null });
    hasCurrentSensitiveConsent.mockResolvedValue(false);
    const { POST } = await import("@/app/api/vault/passport/vision/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fallbackAccepted: true, imageBase64: "abc" }),
      }),
    );
    expect(response.status).toBe(403);
  });

  it("returns 400 when fallback was not accepted", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" } }, error: null });
    hasCurrentSensitiveConsent.mockResolvedValue(true);
    const { POST } = await import("@/app/api/vault/passport/vision/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: "abc" }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it("returns 503 when the vision gateway is not configured", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" } }, error: null });
    hasCurrentSensitiveConsent.mockResolvedValue(true);
    const { POST } = await import("@/app/api/vault/passport/vision/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fallbackAccepted: true, imageBase64: "abc" }),
      }),
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ available: false });
  });
});
