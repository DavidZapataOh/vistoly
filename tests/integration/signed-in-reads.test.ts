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

  it("runs a queued sequences job from the jobs cron", async () => {
    memoryRef.current!.tables.background_jobs.push({
      id: "job-seq",
      kind: "sequences",
      status: "queued",
      attempts: 0,
      max_attempts: 5,
      run_after: "2020-01-01T00:00:00.000Z",
    });
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(
      new Request("http://localhost/api/cron/jobs", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; jobs: Array<{ kind: string; status: string }> };
    expect(body.status).toBe("ok");
    expect(body.jobs.some((job) => job.kind === "sequences" && job.status === "succeeded")).toBe(true);
  });

  it("rejects the jobs cron without the shared secret", async () => {
    const { POST } = await import("@/app/api/cron/jobs/route");
    const response = await POST(new Request("http://localhost/api/cron/jobs", { method: "POST" }));
    expect(response.status).toBe(401);
  });
});
