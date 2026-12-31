import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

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

describe("unauthenticated API smoke", () => {
  beforeEach(() => {
    getClaims.mockReset();
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    memoryRef.current = createMemoryAdmin();
    process.env.CRON_SECRET = "cron-secret";
  });

  it.each([
    ["vault export", async () => (await import("@/app/api/vault/export/route")).GET()],
    ["vault status", async () => (await import("@/app/api/vault/status/route")).GET()],
    ["vault delete", async () =>
      (await import("@/app/api/vault/delete/route")).POST(
        new Request("http://localhost/api/vault/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmation: "no" }),
        }),
      )],
    ["vault preferences", async () =>
      (await import("@/app/api/vault/preferences/route")).PATCH(
        new Request("http://localhost/api/vault/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keepVault: true }),
        }),
      )],
    ["radar confirm", async () =>
      (await import("@/app/api/radar/confirm/route")).POST(
        new Request("http://localhost/api/radar/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "confirm_slot" }),
        }),
      )],
    ["radar payment", async () => (await import("@/app/api/radar/payment/route")).POST()],
    ["invites list", async () => (await import("@/app/api/groups/invites/route")).GET()],
    ["unsubscribe", async () => (await import("@/app/api/messaging/unsubscribe/route")).POST()],
    ["outcome", async () => (await import("@/app/api/expediente/outcome/route")).GET()],
  ])("%s returns 401 without a session", async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(401);
  });

  it("rejects cron routes without the bearer secret", async () => {
    const jobs = await import("@/app/api/cron/jobs/route");
    const reconcile = await import("@/app/api/cron/reconcile-payments/route");
    expect((await jobs.GET(new Request("http://localhost/api/cron/jobs"))).status).toBe(401);
    expect((await reconcile.GET(new Request("http://localhost/api/cron/reconcile-payments"))).status).toBe(401);
  });

  it("rejects scan answers without a session", async () => {
    const scan = await import("@/app/api/scan/answers/route");
    const response = await scan.POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { purpose: "tourism" } }),
      }),
    );
    expect(response.status).toBe(401);
  });
});
