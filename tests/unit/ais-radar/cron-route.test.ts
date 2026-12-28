import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const maybeRunAisProxyProbe = vi.fn();
const runDueRadarTicks = vi.fn();
const createAdminClient = vi.fn();

vi.mock("@/lib/ais-radar/proxy-probe", () => ({
  maybeRunAisProxyProbe: (...args: unknown[]) => maybeRunAisProxyProbe(...args),
}));

vi.mock("@/lib/ais-radar/engine", () => ({
  runDueRadarTicks: (...args: unknown[]) => runDueRadarTicks(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: (...args: unknown[]) => createAdminClient(...args),
}));

describe("GET /api/cron/ais-radar", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    process.env.CRON_SECRET = "cron-secret";
    maybeRunAisProxyProbe.mockReset();
    runDueRadarTicks.mockReset();
    createAdminClient.mockReset();
    maybeRunAisProxyProbe.mockResolvedValue({ ran: false, reason: "not_production" });
    createAdminClient.mockReturnValue({ from: vi.fn() });
    runDueRadarTicks.mockResolvedValue({ processed: 0, expired: 0, results: [] });
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("returns 401 without the cron secret", async () => {
    const { GET } = await import("@/app/api/cron/ais-radar/route");
    const response = await GET(new Request("http://localhost/api/cron/ais-radar"));
    expect(response.status).toBe(401);
    expect(maybeRunAisProxyProbe).not.toHaveBeenCalled();
    expect(runDueRadarTicks).not.toHaveBeenCalled();
  });

  it("runs the proxy probe before radar ticks even when there are no subscriptions", async () => {
    const order: string[] = [];
    maybeRunAisProxyProbe.mockImplementation(async () => {
      order.push("probe");
      return { ran: true, result: { ok: true } };
    });
    runDueRadarTicks.mockImplementation(async () => {
      order.push("radar");
      return { processed: 0, expired: 0, results: [] };
    });

    const { GET } = await import("@/app/api/cron/ais-radar/route");
    const response = await GET(
      new Request("http://localhost/api/cron/ais-radar", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      processed: 0,
      expired: 0,
      dueRemaining: 0,
      workersEnqueued: 0,
    });
    expect(order).toEqual(["probe", "radar"]);
  });

  it("keeps radar ticks running when the proxy probe throws", async () => {
    maybeRunAisProxyProbe.mockRejectedValue(new Error("probe exploded"));
    const { GET } = await import("@/app/api/cron/ais-radar/route");
    const response = await GET(
      new Request("http://localhost/api/cron/ais-radar", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );

    expect(response.status).toBe(200);
    expect(runDueRadarTicks).toHaveBeenCalledTimes(1);
  });
});
