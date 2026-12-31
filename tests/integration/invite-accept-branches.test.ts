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

  it("revokes an unused invite and refuses to revoke an accepted one", async () => {
    const { revokeGroupInvite, loadInvitePreview } = await import("@/lib/groups/invites");
    const admin = asAdminClient(memory) as never;
    const created = await createGroupInvite(admin, OWNER, { invitedLabel: "Prima" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const revoked = await revokeGroupInvite(admin, OWNER, created.invite.id);
    expect(revoked.ok).toBe(true);
    const again = await revokeGroupInvite(admin, OWNER, created.invite.id);
    expect(again.ok).toBe(true);
    const preview = await loadInvitePreview(admin, created.token);
    expect(preview).toMatchObject({ ok: false, status: 410 });

    const second = await createGroupInvite(admin, OWNER, {});
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    memory.tables.group_invites[1]!.accepted_by = GUEST;
    const blocked = await revokeGroupInvite(admin, OWNER, second.invite.id);
    expect(blocked).toMatchObject({ ok: false, status: 400 });
    const missing = await revokeGroupInvite(admin, OWNER, "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee");
    expect(missing).toMatchObject({ ok: false, status: 404 });

    const expired = await createGroupInvite(admin, OWNER, { invitedLabel: "Tía" });
    expect(expired.ok).toBe(true);
    if (!expired.ok) return;
    memory.tables.group_invites[memory.tables.group_invites.length - 1]!.expires_at = "2020-01-01T00:00:00.000Z";
    const expiredPreview = await loadInvitePreview(admin, expired.token);
    expect(expiredPreview).toMatchObject({ ok: false, status: 410 });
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
