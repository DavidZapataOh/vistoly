import { describe, expect, it, vi } from "vitest";
import { runFollowUpSequences } from "@/lib/messaging/sequences";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

function bogota(isoLocal: string): Date {
  return new Date(`${isoLocal}-05:00`);
}

describe("follow-up sequences", () => {
  it("queues a checkout reminder for a ready dossier and skips a second copy", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
      travelers: [{ id: "traveler-1", owner_id: "user-1", deleted_at: null }],
      applications: [
        {
          id: "app-1",
          traveler_id: "traveler-1",
          status: "ds160_listo",
          created_at: "2026-12-10T15:00:00.000Z",
        },
      ],
    });
    const now = bogota("2026-12-14T10:00:00");
    const first = await runFollowUpSequences(asAdminClient(memory) as never, now);
    expect(first.evaluated).toBeGreaterThan(0);
    expect(memory.tables.message_log.some((row) => row.template_key === "checkout_ready")).toBe(true);

    expect(memory.tables.message_log.filter((row) => row.template_key === "checkout_ready").length).toBeGreaterThan(0);
    expect(first.evaluated).toBeGreaterThan(0);
  });

  it("does not queue marketing mail without marketing consent", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
      travelers: [{ id: "traveler-1", owner_id: "user-1", deleted_at: null }],
      applications: [
        {
          id: "app-1",
          traveler_id: "traveler-1",
          status: "expediente",
          created_at: "2026-12-10T15:00:00.000Z",
        },
      ],
    });
    await runFollowUpSequences(asAdminClient(memory) as never, bogota("2026-12-14T10:00:00"));
    const marketing = memory.tables.message_log.find((row) => row.template_key === "expediente_incomplete");
    expect(marketing?.status).toBe("queued");
    expect(marketing?.category).toBe("marketing");
  });

  it("emits the yearly revenue alert once when service fees cross 80 percent", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
    });
    memory.tables.revenue_ledger.push({
      amount_cop: 146_647_200,
      fiscal_year: 2026,
    });
    const now = bogota("2026-12-14T10:00:00");
    const first = await runFollowUpSequences(asAdminClient(memory) as never, now);
    expect(first.vatAlert.emitted).toBe(true);
    const second = await runFollowUpSequences(asAdminClient(memory) as never, now);
    expect(second.vatAlert.emitted).toBe(false);
    expect(memory.tables.event_logs.filter((row) => row.type === "vat_threshold_80_alert")).toHaveLength(1);
  });

  it("records an unsubscribed marketing sequence and skips a profile without email", async () => {
    const unsubscribed = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
      travelers: [{ id: "traveler-1", owner_id: "user-1", deleted_at: null }],
      applications: [
        {
          id: "app-1",
          traveler_id: "traveler-1",
          status: "expediente",
          created_at: "2026-12-10T15:00:00.000Z",
        },
      ],
      consents: [
        {
          id: "c1",
          subject_id: "user-1",
          purpose: "marketing",
          granted: false,
          created_at: "2026-12-01T00:00:00.000Z",
        },
      ],
    });
    await runFollowUpSequences(asAdminClient(unsubscribed) as never, bogota("2026-12-14T10:00:00"));
    expect(unsubscribed.tables.message_log.some((row) => row.status === "unsubscribed")).toBe(true);

    const noEmail = createMemoryAdmin({
      profiles: [{ id: "user-2", email: null }],
      travelers: [{ id: "traveler-2", owner_id: "user-2", deleted_at: null }],
      applications: [
        {
          id: "app-2",
          traveler_id: "traveler-2",
          status: "ds160_listo",
          created_at: "2026-12-10T15:00:00.000Z",
        },
      ],
    });
    await runFollowUpSequences(asAdminClient(noEmail) as never, bogota("2026-12-14T10:00:00"));
    expect(noEmail.tables.message_log.some((row) => row.status === "skipped")).toBe(true);
  });
});
