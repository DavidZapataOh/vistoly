import { describe, expect, it, vi } from "vitest";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

function bogota(isoLocal: string): Date {
  return new Date(`${isoLocal}-05:00`);
}

function seedMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: "msg-1",
    user_id: "user-1",
    channel: "email",
    category: "transactional",
    template_key: "checkout_ready",
    status: "queued",
    scheduled_for: "2026-12-14T12:00:00.000Z",
    claimed_until: null,
    claimed_by: null,
    sent_at: null,
    ...overrides,
  };
}

describe("message drain", () => {
  it("skips a transactional email when the profile has no address", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: null }],
    });
    memory.tables.message_log.push(seedMessage());
    const result = await drainQueuedMessages(asAdminClient(memory) as never, bogota("2026-12-14T10:00:00"));
    expect(result.skipped).toBe(1);
    expect(result.sent).toBe(0);
    expect(memory.tables.message_log[0]?.status).toBe("skipped");
  });

  it("defers marketing mail when the recipient has not granted marketing consent", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
    });
    memory.tables.message_log.push(seedMessage({ category: "marketing", template_key: "practice_nudge" }));
    const result = await drainQueuedMessages(asAdminClient(memory) as never, bogota("2026-12-14T10:00:00"));
    expect(result.deferred).toBe(1);
    expect(result.sent).toBe(0);
    expect(memory.tables.message_log[0]?.status).toBe("queued");
  });

  it("defers contact outside the Ley 2300 window and keeps the message queued", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
    });
    memory.tables.message_log.push(seedMessage({ scheduled_for: "2026-12-14T10:00:00.000Z" }));
    const result = await drainQueuedMessages(asAdminClient(memory) as never, bogota("2026-12-14T06:30:00"));
    expect(result.deferred).toBe(1);
    expect(memory.tables.message_log[0]?.status).toBe("queued");
    expect(String(memory.tables.message_log[0]?.scheduled_for)).toContain("2026-12-14");
  });

  it("does not send the same template twice", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
    });
    memory.tables.message_log.push(
      seedMessage({
        id: "msg-sent",
        status: "sent",
        sent_at: "2026-12-13T15:00:00.000Z",
      }),
      seedMessage({ id: "msg-2" }),
    );
    const result = await drainQueuedMessages(asAdminClient(memory) as never, bogota("2026-12-14T10:00:00"));
    expect(result.skipped).toBe(1);
    expect(memory.tables.message_log.find((row) => row.id === "msg-2")?.status).toBe("skipped");
  });

  it("marks a due email skipped when Resend is not configured", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: "user-1", email: "ana@example.com" }],
    });
    memory.tables.message_log.push(seedMessage());
    const previousKey = process.env.RESEND_API_KEY;
    const previousFrom = process.env.RESEND_FROM_EMAIL;
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    const result = await drainQueuedMessages(asAdminClient(memory) as never, bogota("2026-12-14T10:00:00"));
    if (previousKey) process.env.RESEND_API_KEY = previousKey;
    if (previousFrom) process.env.RESEND_FROM_EMAIL = previousFrom;
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
    expect(memory.tables.message_log[0]?.status).toBe("skipped");
  });
});
