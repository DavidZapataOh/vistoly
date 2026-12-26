import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const GROUP = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const ORDER = "cccccccc-cccc-cccc-cccc-cccccccccccc";

function seedPendingOrder() {
  const memory = createMemoryAdmin({
    profiles: [{ id: USER, email: "ana@example.com" }],
  });
  memory.tables.travel_groups = [{ id: GROUP, owner_id: USER, created_at: "2026-01-01T00:00:00.000Z" }];
  memory.tables.orders = [
    {
      id: ORDER,
      group_id: GROUP,
      kind: "ds160",
      amount_cop: 199000,
      people_count: 1,
      reference: "vis_sandbox_guard",
      status: "pendiente",
      provider: "bold",
      payment_link: "LNK_SANDBOX_GUARD",
      created_at: "2026-01-01T00:00:00.000Z",
    },
  ];
  memoryRef.current = memory;
}

describe("checkout sandbox fail-closed guard", () => {
  const original = {
    BOLD_ENV: process.env.BOLD_ENV,
    BOLD_IDENTITY_KEY: process.env.BOLD_IDENTITY_KEY,
    BOLD_WEBHOOK_SECRET: process.env.BOLD_WEBHOOK_SECRET,
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
  };

  beforeEach(() => {
    getClaims.mockReset();
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
    process.env.BOLD_ENV = "sandbox";
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.BOLD_WEBHOOK_SECRET;
    seedPendingOrder();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it.each(["production", "preview"] as const)(
    "returns 503 on Vercel %s sandbox without keys and does not mark the order paid",
    async (vercelEnv) => {
      process.env.VERCEL_ENV = vercelEnv;
      delete process.env.VERCEL;

      const { POST } = await import("@/app/api/checkout/sandbox/route");
      const response = await POST(
        new Request("http://localhost/api/checkout/sandbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: ORDER, reference: "vis_sandbox_guard" }),
        }),
      );

      expect([403, 503]).toContain(response.status);
      expect(memoryRef.current?.tables.orders[0]?.status).toBe("pendiente");
      expect(memoryRef.current?.tables.payments).toHaveLength(0);
    },
  );
});
