import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptGroupInvite, createGroupInvite, hashInviteToken } from "@/lib/groups/invites";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const OWNER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const GUEST = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const GROUP = "cccccccc-cccc-cccc-cccc-cccccccccccc";

describe("invite acceptance branches", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(() => {
    memory = createMemoryAdmin({
      profiles: [
        { id: OWNER, email: "owner@example.com" },
        { id: GUEST, email: "guest@example.com" },
      ],
    });
    memory.tables.travel_groups.push({ id: GROUP, owner_id: OWNER, created_at: "2026-12-01T00:00:00.000Z" });
    memory.tables.group_members.push({
      group_id: GROUP,
      traveler_id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
      role: "titular",
      is_minor: false,
    });
  });

  it("rejects a revoked, expired, or self-accepted invite", async () => {
    const admin = asAdminClient(memory) as never;
    const created = await createGroupInvite(admin, OWNER, { invitedLabel: "Hermana" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const self = await acceptGroupInvite(admin, OWNER, "owner@example.com", created.token);
    expect(self).toMatchObject({ ok: false, status: 400 });

    memory.tables.group_invites[0]!.revoked_at = "2026-12-02T00:00:00.000Z";
    const revoked = await acceptGroupInvite(admin, GUEST, "guest@example.com", created.token);
    expect(revoked).toMatchObject({ ok: false, status: 410 });

    memory.tables.group_invites[0]!.revoked_at = null;
    memory.tables.group_invites[0]!.expires_at = "2020-01-01T00:00:00.000Z";
    const expired = await acceptGroupInvite(admin, GUEST, "guest@example.com", created.token);
    expect(expired).toMatchObject({ ok: false, status: 410 });
    expect(hashInviteToken(created.token)).toBe(memory.tables.group_invites[0]?.token_hash);
  });

  it("lets a guest accept a live invite and join as a companion", async () => {
    process.env.VAULT_MASTER_KEY_ENV = (await import("node:crypto")).randomBytes(32).toString("base64");
    const admin = asAdminClient(memory) as never;
    const created = await createGroupInvite(admin, OWNER, { invitedLabel: "Hermana" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const accepted = await acceptGroupInvite(admin, GUEST, "guest@example.com", created.token);
    expect(accepted.ok).toBe(true);
    expect(memory.tables.group_members.some((row) => row.group_id === GROUP && row.role === "acompanante")).toBe(true);
    expect(memory.tables.group_invites[0]?.accepted_by).toBe(GUEST);

    const again = await acceptGroupInvite(admin, GUEST, "guest@example.com", created.token);
    expect(again).toMatchObject({ ok: false, status: 409 });
  });
});
