import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

vi.mock("@/lib/jobs/queue", async () => {
  const actual = await vi.importActual<typeof import("@/lib/jobs/queue")>("@/lib/jobs/queue");
  return {
    ...actual,
    claimJobs: async () => [
      { id: "job-seq", kind: "sequences", attempts: 1, max_attempts: 3 },
      { id: "job-unknown", kind: "not_a_real_job", attempts: 1, max_attempts: 3 },
    ],
  };
});

describe("jobs cron", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "cron-secret";
    memoryRef.current = createMemoryAdmin();
  });

  it("runs claimed jobs and reports an unknown kind as succeeded without side effects", async () => {
    const { POST } = await import("@/app/api/cron/jobs/route");
    const response = await POST(
      new Request("https://vistoly.test/api/cron/jobs", {
        method: "POST",
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      jobs: Array<{ id: string; status: string }>;
    };
    expect(body.status).toBe("ok");
    expect(body.jobs.map((job) => job.id).sort()).toEqual(["job-seq", "job-unknown"]);
    expect(body.jobs.every((job) => job.status === "succeeded")).toBe(true);
  });
});
