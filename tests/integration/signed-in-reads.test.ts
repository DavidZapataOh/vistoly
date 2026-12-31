import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";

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

describe("signed-in reads and payment gates", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.CRON_SECRET = "cron-secret";
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  it("returns saved scan answers for the signed-in user", async () => {
    const { GET } = await import("@/app/api/scan/answers/route");
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ answers: {} });
  });

  it("blocks the DS-160 PDF until the group has paid", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { GET } = await import("@/app/api/ds160/[travelerId]/pdf/route");
    const response = await GET(new Request("http://localhost/pdf"), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: "payment_required" });
  });

  it("returns 500 from the jobs cron when the claim RPC is unavailable", async () => {
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(
      new Request("http://localhost/api/cron/jobs", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "No se pudieron ejecutar los trabajos" });
  });
});
