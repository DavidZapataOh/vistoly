import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

describe("payment reconcile cron", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "cron-secret";
    process.env.BOLD_WEBHOOK_SECRET = "test_bold_webhook_secret";
    process.env.BOLD_API_URL = "http://bold.local";
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.VERCEL;
    memoryRef.current = createMemoryAdmin();
    memoryRef.current.tables.orders.push({
      id: "order-1",
      group_id: "group-1",
      reference: "vis_reconcile",
      amount_cop: 199000,
      status: "pendiente",
      kind: "ds160",
      payment_link: "LNK_RECON",
      created_at: "2026-12-14T12:00:00.000Z",
      people_count: 1,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.BOLD_API_URL;
  });

  it("closes a pending order when the local Bold status is paid for the quoted amount", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id: "LNK_RECON",
            status: "PAID",
            total: 199000,
            reference: "vis_reconcile",
            transaction_id: "txn_recon",
            payment_method: "PSE",
          }),
          { status: 200 },
        ),
      ),
    );
    const { GET } = await import("@/app/api/cron/reconcile-payments/route");
    const response = await GET(
      new Request("http://localhost/api/cron/reconcile-payments", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, checked: 1, closed: 1 });
    expect(memoryRef.current!.tables.orders[0]?.status).toBe("pagado");
  });

  it("leaves the order pending when Bold status cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 500 })),
    );
    const { GET } = await import("@/app/api/cron/reconcile-payments/route");
    const response = await GET(
      new Request("http://localhost/api/cron/reconcile-payments", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, checked: 1, closed: 0 });
    expect(memoryRef.current!.tables.orders[0]?.status).toBe("pendiente");
  });
});
