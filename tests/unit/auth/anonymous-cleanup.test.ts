import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";
import { runAnonymousUserCleanup } from "@/lib/auth/anonymous-cleanup";

vi.mock("server-only", () => ({}));

function cleanupAdmin(options?: {
  rpcIds?: string[];
  rpcError?: boolean;
  failOn?: Array<{ table?: string; op?: "select" | "insert" | "update" | "delete" }>;
  seed?: (memory: ReturnType<typeof createMemoryAdmin>) => void;
}) {
  const memory = createMemoryAdmin({ failOn: options?.failOn });
  options?.seed?.(memory);
  const deleted: string[] = [];
  const admin = {
    ...asAdminClient(memory),
    rpc: async (fn: string) => {
      if (fn === "list_stale_anonymous_user_ids") {
        if (options?.rpcError) return { data: null, error: { message: "rpc_failed", name: "PostgrestError" } };
        return { data: (options?.rpcIds ?? []).map((id) => ({ id })), error: null };
      }
      return memory.rpc(fn, {});
    },
    auth: {
      admin: {
        async deleteUser(id: string) {
          deleted.push(id);
          return { data: { user: null }, error: null };
        },
      },
    },
  };
  return { admin, memory, deleted };
}

describe("anonymous user cleanup", () => {
  it("filters protected relations in the SQL function and does not fall back to listUsers", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase/migrations/0020_anonymous_user_cleanup.sql"),
      "utf8",
    );
    expect(sql).toContain("anonymous_user_has_protected_data");
    expect(sql).toContain("consent_logs");
    expect(sql).toContain("travelers");
    expect(sql).toContain("travel_groups");
    expect(sql).toContain("orders");
    expect(sql).toContain("group_members");
    expect(sql).toContain("radar_subscriptions");
    expect(sql).toContain("applications");
    expect(sql).toContain("vault_documents");
    expect(sql).toContain("message_log");
    expect(sql).toContain("group_invites");
    expect(sql).toContain("agency_members");
    expect(sql).toContain("storage.objects");
    const source = readFileSync(path.join(process.cwd(), "lib/auth/anonymous-cleanup.ts"), "utf8");
    expect(source).not.toContain("listUsers");
    expect(source).not.toContain('from("profiles").delete');
  });

  it("deletes a stale anonymous user with no protected data", async () => {
    const { admin, memory, deleted } = cleanupAdmin({ rpcIds: ["anon-old"] });
    const result = await runAnonymousUserCleanup(admin as never, new Date("2026-12-31T00:00:00.000Z"));
    expect(result).toEqual({ examined: 1, deleted: 1, skipped: 0 });
    expect(deleted).toEqual(["anon-old"]);
    expect(memory.tables.event_logs[0]).toMatchObject({
      type: "anonymous_cleanup",
      payload_min: { examined: 1, deleted: 1, skipped: 0 },
    });
    expect(JSON.stringify(memory.tables.event_logs[0])).not.toMatch(/@/);
  });

  it("does not delete anyone when a protection query errors", async () => {
    const { admin, deleted } = cleanupAdmin({
      rpcIds: ["anon-old"],
      failOn: [{ table: "consent_logs", op: "select" }],
    });
    const result = await runAnonymousUserCleanup(admin as never, new Date("2026-12-31T00:00:00.000Z"));
    expect(result.deleted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(deleted).toEqual([]);
  });

  it("does nothing when the listing RPC errors", async () => {
    const { admin, deleted } = cleanupAdmin({ rpcError: true });
    const result = await runAnonymousUserCleanup(admin as never, new Date("2026-12-31T00:00:00.000Z"));
    expect(result).toEqual({ examined: 0, deleted: 0, skipped: 0 });
    expect(deleted).toEqual([]);
  });

  it("still deletes a later unprotected user when more than 50 protected users exist", async () => {
    const { admin, deleted } = cleanupAdmin({
      rpcIds: ["anon-deletable"],
      seed(memory) {
        for (let index = 0; index < 51; index += 1) {
          memory.tables.consent_logs.push({
            id: `c-${index}`,
            subject_id: `anon-protected-${index}`,
            purpose: "datos_personales",
            granted: true,
          });
        }
      },
    });
    const result = await runAnonymousUserCleanup(admin as never, new Date("2026-12-31T00:00:00.000Z"));
    expect(result).toEqual({ examined: 1, deleted: 1, skipped: 0 });
    expect(deleted).toEqual(["anon-deletable"]);
  });

  it.each([
    ["consent", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.consent_logs.push({ id: "c1", subject_id: "anon-kept", purpose: "datos_personales", granted: true });
    }],
    ["traveler", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.travelers.push({ id: "t1", owner_id: "anon-kept" });
    }],
    ["group", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.travel_groups.push({ id: "g1", owner_id: "anon-kept" });
    }],
    ["order", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.travel_groups.push({ id: "g1", owner_id: "anon-kept" });
      memory.tables.orders.push({ id: "o1", group_id: "g1" });
    }],
    ["radar", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.radar_subscriptions.push({ id: "r1", owner_id: "anon-kept", group_id: "g1" });
    }],
    ["message", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.message_log.push({ id: "m1", user_id: "anon-kept" });
    }],
    ["invite", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.group_invites.push({ id: "i1", invited_by: "anon-kept", group_id: "g1" });
    }],
    ["accepted invite", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.group_invites.push({ id: "i2", invited_by: "other", accepted_by: "anon-kept", group_id: "g1" });
    }],
    ["agency", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.agency_members.push({ agency_id: "a1", user_id: "anon-kept" });
    }],
    ["profile email", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.tables.profiles.push({ id: "anon-kept", email: "kept@example.com" });
    }],
    ["storage", (memory: ReturnType<typeof createMemoryAdmin>) => {
      memory.storage.set("user/anon-kept/file.bin", Buffer.from("x"));
    }],
  ])("keeps a user with %s data", async (_label, seed) => {
    const { admin, deleted } = cleanupAdmin({ rpcIds: ["anon-kept"], seed });
    const result = await runAnonymousUserCleanup(admin as never, new Date("2026-12-31T00:00:00.000Z"));
    expect(result.deleted).toBe(0);
    expect(result.skipped).toBe(1);
    expect(deleted).toEqual([]);
  });
});
