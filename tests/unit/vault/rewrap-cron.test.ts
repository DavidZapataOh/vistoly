import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("GET /api/cron/rewrap-deks", () => {
  const originalSecret = process.env.CRON_SECRET;
  const originalKms = process.env.KMS_KEY_ID;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
    if (originalKms === undefined) delete process.env.KMS_KEY_ID;
    else process.env.KMS_KEY_ID = originalKms;
  });

  it("returns 401 without the cron secret", async () => {
    process.env.CRON_SECRET = "cron-secret";
    const { GET } = await import("@/app/api/cron/rewrap-deks/route");
    const response = await GET(new Request("http://localhost/api/cron/rewrap-deks"));
    expect(response.status).toBe(401);
  });

  it("skips safely when KMS is not configured", async () => {
    process.env.CRON_SECRET = "cron-secret";
    delete process.env.KMS_KEY_ID;
    const { GET } = await import("@/app/api/cron/rewrap-deks/route");
    const response = await GET(
      new Request("http://localhost/api/cron/rewrap-deks", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "skipped",
      reason: "kms_not_configured",
    });
  });
});
