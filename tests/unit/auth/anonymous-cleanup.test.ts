import { describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";
import { runAnonymousUserCleanup } from "@/lib/auth/anonymous-cleanup";

vi.mock("server-only", () => ({}));

describe("anonymous user cleanup", () => {
  it("deletes stale anonymous users that have no consent, travelers, or orders", async () => {
    const memory = createMemoryAdmin();
    const deleted: string[] = [];
    const admin = {
      ...asAdminClient(memory),
      rpc: async (fn: string) => {
        if (fn === "list_stale_anonymous_user_ids") {
          return { data: [{ id: "anon-old" }, { id: "anon-kept" }], error: null };
        }
        return memory.rpc(fn, {});
      },
      auth: {
        admin: {
          async deleteUser(id: string) {
            deleted.push(id);
            return { data: { user: null }, error: null };
          },
          async listUsers() {
            return { data: { users: [] }, error: null };
          },
        },
      },
    };
    memory.tables.consent_logs.push({
      id: "c1",
      subject_id: "anon-kept",
      purpose: "datos_personales",
      granted: true,
    });

    const result = await runAnonymousUserCleanup(admin as never, new Date("2026-12-31T00:00:00.000Z"));
    expect(result).toEqual({ examined: 2, deleted: 1, skipped: 1 });
    expect(deleted).toEqual(["anon-old"]);
    expect(memory.tables.event_logs[0]).toMatchObject({
      type: "anonymous_cleanup",
      payload_min: { examined: 2, deleted: 1, skipped: 1 },
    });
    expect(JSON.stringify(memory.tables.event_logs[0])).not.toMatch(/@/);
  });
});
