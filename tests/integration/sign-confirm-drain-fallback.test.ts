import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmRadarSlot } from "@/lib/ais-radar/service";
import { drainQueuedMessages } from "@/lib/messaging/drain";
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

describe("sign, radar confirm, and drain fallback", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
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

  it("rejects signing before payment and an invalid traveler id", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { POST } = await import("@/app/api/ds160/[travelerId]/sign/route");
    const invalid = await POST(new Request("http://localhost/sign", { method: "POST" }), {
      params: Promise.resolve({ travelerId: "bad" }),
    });
    expect(invalid.status).toBe(400);
    const unpaid = await POST(new Request("http://localhost/sign", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(unpaid.status).toBe(409);
    await expect(unpaid.json()).resolves.toMatchObject({ error: "payment_required" });
  });

  it("pauses the radar from a confirmation action and expires a stale pending slot", async () => {
    const memory = memoryRef.current!;
    memory.tables.radar_subscriptions.push({
      id: "radar-1",
      owner_id: USER,
      status: "awaiting_confirmation",
      pending_expires_at: "2020-01-01T00:00:00.000Z",
    });
    const paused = await confirmRadarSlot(asAdminClient(memory) as never, USER, "pause_radar");
    expect(paused).toMatchObject({ ok: true, result: { status: "paused" } });

    memory.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    const expired = await confirmRadarSlot(asAdminClient(memory) as never, USER, "keep_current");
    expect(expired).toMatchObject({ ok: false, status: 410 });
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("active");

    memory.tables.radar_subscriptions[0]!.status = "awaiting_confirmation";
    memory.tables.radar_subscriptions[0]!.pending_expires_at = "2099-01-01T00:00:00.000Z";
    const kept = await confirmRadarSlot(asAdminClient(memory) as never, USER, "keep_current");
    expect(kept).toMatchObject({ ok: true, result: { status: "kept" } });
    expect(memory.tables.radar_subscriptions[0]?.status).toBe("active");
  });

  it("falls back to the message table when the claim RPC is missing", async () => {
    const memory = memoryRef.current!;
    memory.tables.message_log.push({
      id: "msg-fallback",
      user_id: USER,
      channel: "email",
      category: "transactional",
      template_key: "checkout_ready",
      status: "queued",
      scheduled_for: "2026-12-14T12:00:00.000Z",
      claimed_until: null,
      claimed_by: null,
      sent_at: null,
    });
    const admin = asAdminClient(memory) as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
    };
    const original = admin.rpc.bind(admin);
    admin.rpc = async (fn, args) => {
      if (fn === "claim_due_messages") {
        return { data: null, error: { message: "Could not find the function claim_due_messages" } };
      }
      return original(fn, args);
    };
    const result = await drainQueuedMessages(admin as never, new Date("2026-12-14T15:00:00.000Z"));
    expect(result.examined).toBe(1);
    expect(memory.tables.message_log[0]?.status).toBe("skipped");
  });
});
