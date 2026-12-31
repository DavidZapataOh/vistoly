import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasFinalPdfGenerated } from "@/lib/ds160/service";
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

describe("group capacity, outcomes, scans, and jobs", () => {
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

  it("refuses an adult add, a minor without a guardian, and a seventh member", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { POST } = await import("@/app/api/grupo/members/route");
    const adult = await POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isMinor: false }),
      }),
    );
    expect(adult.status).toBe(400);
    const noGuardian = await POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isMinor: true, guardianConsent: true }),
      }),
    );
    expect(noGuardian.status).toBe(400);

    const groupId = memoryRef.current!.tables.travel_groups[0]?.id as string;
    for (let index = 0; index < 5; index += 1) {
      memoryRef.current!.tables.group_members.push({
        group_id: groupId,
        traveler_id: `minor-${index}`,
        role: "acompanante",
        is_minor: true,
        guardian_traveler_id: hub.activeTravelerId,
      });
    }
    const full = await POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: hub.activeTravelerId,
          guardianConsent: true,
        }),
      }),
    );
    expect(full.status).toBe(400);

    const { DELETE } = await import("@/app/api/grupo/members/[memberId]/route");
    const missing = await DELETE(new Request("http://localhost/member", { method: "DELETE" }), {
      params: Promise.resolve({ memberId: "ffffffff-ffff-ffff-ffff-ffffffffffff" }),
    });
    expect(missing.status).toBe(404);
  });

  it("lists outcome cards and reopens a ready dossier on review", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const application = memoryRef.current!.tables.applications[0]!;
    application.status = "ds160_listo";
    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    const reviewed = await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(reviewed.status).toBe(200);
    expect(memoryRef.current!.tables.applications[0]?.status).toBe("expediente");

    const { GET } = await import("@/app/api/expediente/outcome/route");
    const cards = await GET();
    expect(cards.status).toBe(200);
    const body = (await cards.json()) as { travelers: Array<{ travelerId: string }> };
    expect(body.travelers.some((row) => row.travelerId === hub.activeTravelerId)).toBe(true);
  });

  it("rejects an invalid scan body and an unsigned scan save", async () => {
    const { POST } = await import("@/app/api/scan/answers/route");
    const invalid = await POST(new Request("http://localhost/api/scan/answers", { method: "POST", body: "{" }));
    expect(invalid.status).toBe(400);
    getClaims.mockResolvedValue({ data: { claims: {} }, error: null });
    const unsigned = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: {} }),
      }),
    );
    expect(unsigned.status).toBe(401);
  });

  it("returns 500 when checkout cannot insert the order", async () => {
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      failOn: [{ table: "orders", op: "insert" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { completeDs160Answers } = await import("../helpers/complete-ds160");
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    const checkout = await import("@/app/api/checkout/route");
    const response = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ error: "No se pudo crear el pedido" });
  });

  it("runs a radar tick batch job", async () => {
    memoryRef.current!.tables.background_jobs.push({
      id: "job-radar",
      kind: "radar_tick_batch",
      status: "queued",
      attempts: 0,
      max_attempts: 3,
      run_after: "2020-01-01T00:00:00.000Z",
    });
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(
      new Request("http://localhost/api/cron/jobs", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { jobs: Array<{ kind: string; status: string }> };
    expect(body.jobs.some((job) => job.kind === "radar_tick_batch" && job.status === "succeeded")).toBe(true);
  });

  it("treats a stored final PDF timestamp as already generated", async () => {
    const generated = await hasFinalPdfGenerated(asAdminClient(memoryRef.current!) as never, {
      id: "app",
      ds160_progress: { ds160_final_generated_at: "2026-12-14T15:00:00.000Z" },
    } as never);
    expect(generated).toBe(true);
    const missing = await hasFinalPdfGenerated(asAdminClient(memoryRef.current!) as never, {
      id: "app-missing",
      ds160_progress: ["not", "an", "object"],
    } as never);
    expect(missing).toBe(false);
  });
});
