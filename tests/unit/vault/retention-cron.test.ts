import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("GET /api/cron/vault-retention", () => {
  const originalSecret = process.env.CRON_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("returns 401 without the cron secret", async () => {
    process.env.CRON_SECRET = "cron-secret";
    const { GET } = await import("@/app/api/cron/vault-retention/route");
    const response = await GET(new Request("http://localhost/api/cron/vault-retention"));
    expect(response.status).toBe(401);
  });
});
