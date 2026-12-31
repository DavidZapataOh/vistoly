import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("cron and sandbox gates", () => {
  it("rejects vault retention without the cron secret", async () => {
    const { GET } = await import("@/app/api/cron/vault-retention/route");
    const response = await GET(new Request("https://vistoly.test/api/cron/vault-retention"));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "No autorizado" });
  });

  it("rejects the jobs cron without the cron secret", async () => {
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(new Request("https://vistoly.test/api/cron/jobs"));
    expect(response.status).toBe(401);
  });

  it("does not invent a paid sandbox order without a signed-in session", async () => {
    const { POST } = await import("@/app/api/checkout/sandbox/route");
    const response = await POST(
      new Request("https://vistoly.test/api/checkout/sandbox", {
        method: "POST",
        body: JSON.stringify({ orderId: "o1", reference: "r1" }),
      }),
    );
    expect(response.status).toBeGreaterThanOrEqual(401);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBeTruthy();
  });
});
