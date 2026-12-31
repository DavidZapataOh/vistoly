import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { acceptGroupInvite, createGroupInvite } from "@/lib/groups/invites";
import { addGroupMember, removeGroupMember } from "@/lib/expediente/service";
import { ensureOwnerWorkspace } from "@/lib/expediente/workspace";
import { fulfillUnfulfilledPaidOrders } from "@/lib/payments/fulfill";
import { PAID_GROUP_MEMBERSHIP_LOCKED } from "@/lib/payments/group-lock";
import { seedPersonalConsent } from "../helpers/personal-consent";

vi.mock("server-only", () => ({}));

const OWNER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const COMPANION = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("paid group membership lock", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memory = createMemoryAdmin({
      profiles: [
        { id: OWNER, email: "owner@example.com" },
        { id: COMPANION, email: "companion@example.com" },
      ],
    });
    seedPersonalConsent(memory, OWNER);
    seedPersonalConsent(memory, COMPANION);
  });

  async function paidOwnerGroup() {
    const admin = asAdminClient(memory);
    const workspace = await ensureOwnerWorkspace(admin as never, OWNER, "owner@example.com");
    memory.tables.orders.push({
      id: crypto.randomUUID(),
      group_id: workspace.groupId,
      kind: "ds160",
      amount_cop: 199000,
      people_count: 1,
      reference: "vis_paid_lock",
      status: "pagado",
      created_at: new Date().toISOString(),
    });
    return { admin, groupId: workspace.groupId, travelerId: workspace.traveler.id };
  }

  it("refuses to add a minor after the DS-160 order is paid", async () => {
    const { admin, travelerId } = await paidOwnerGroup();
    const added = await addGroupMember(admin as never, OWNER, "owner@example.com", {
      isMinor: true,
      guardianTravelerId: travelerId,
      guardianConsent: true,
      givenNames: "Luis",
      surnames: "Pérez",
    });
    expect(added).toMatchObject({ ok: false, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED });
    expect(memory.tables.group_members).toHaveLength(1);
  });

  it("refuses to create or accept an adult invite after payment", async () => {
    const { admin } = await paidOwnerGroup();
    const created = await createGroupInvite(admin as never, OWNER, { invitedLabel: "Pareja" });
    expect(created).toMatchObject({ ok: false, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED });

    memory.tables.orders = [];
    const unpaidInvite = await createGroupInvite(admin as never, OWNER, { invitedLabel: "Pareja" });
    expect(unpaidInvite.ok).toBe(true);
    if (!unpaidInvite.ok) throw new Error("invite_create_failed");

    const groupId = memory.tables.travel_groups[0]?.id;
    memory.tables.orders.push({
      id: crypto.randomUUID(),
      group_id: groupId,
      kind: "ds160",
      amount_cop: 199000,
      people_count: 1,
      reference: "vis_paid_after_invite",
      status: "pagado",
      created_at: new Date().toISOString(),
    });

    const accepted = await acceptGroupInvite(
      admin as never,
      COMPANION,
      "companion@example.com",
      unpaidInvite.token,
    );
    expect(accepted).toMatchObject({ ok: false, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED });
    expect(memory.tables.group_members).toHaveLength(1);
  });

  it("refuses to remove a companion after payment", async () => {
    const admin = asAdminClient(memory);
    await ensureOwnerWorkspace(admin as never, OWNER, "owner@example.com");
    const invite = await createGroupInvite(admin as never, OWNER, { invitedLabel: "Pareja" });
    expect(invite.ok).toBe(true);
    if (!invite.ok) throw new Error("invite_create_failed");
    const accepted = await acceptGroupInvite(admin as never, COMPANION, "companion@example.com", invite.token);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) throw new Error("accept_failed");

    memory.tables.orders.push({
      id: crypto.randomUUID(),
      group_id: accepted.groupId,
      kind: "ds160",
      amount_cop: 348000,
      people_count: 2,
      reference: "vis_paid_two",
      status: "pagado",
      created_at: new Date().toISOString(),
    });

    const removed = await removeGroupMember(admin as never, OWNER, "owner@example.com", accepted.travelerId);
    expect(removed).toMatchObject({ ok: false, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED });
    expect(memory.tables.group_members).toHaveLength(2);
  });

  it("does not unlock a traveler who joined after the paid people count", async () => {
    const { admin, groupId, travelerId } = await paidOwnerGroup();
    const extraTraveler = crypto.randomUUID();
    memory.tables.travelers.push({
      id: extraTraveler,
      owner_id: COMPANION,
      dek_wrapped: "wrapped",
      dek_provider: "env",
      dek_version: 1,
      keep_vault: false,
      deleted_at: null,
    });
    memory.tables.group_members.push({
      group_id: groupId,
      traveler_id: extraTraveler,
      role: "acompanante",
      is_minor: false,
      guardian_traveler_id: null,
    });
    memory.tables.applications.push({
      id: crypto.randomUUID(),
      traveler_id: travelerId,
      group_id: groupId,
      status: "ds160_listo",
    });
    memory.tables.applications.push({
      id: crypto.randomUUID(),
      traveler_id: extraTraveler,
      group_id: groupId,
      status: "ds160_listo",
    });

    const result = await fulfillUnfulfilledPaidOrders(admin as never);
    expect(result.applicationsUpdated).toBe(0);
    expect(memory.tables.applications.some((row) => row.status === "pagado")).toBe(false);
  });

  it("ships migration 0021 that locks insert, update, and delete after payment", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/0021_paid_group_membership_lock.sql", "utf8");
    expect(sql).toContain("Apply this file after 0020_anonymous_user_cleanup.sql");
    expect(sql).toContain("before insert or update or delete on public.group_members");
    expect(sql).toContain("new.group_id is distinct from old.group_id");
    expect(sql).toContain("paid travel group cannot be deleted while travelers remain");
    expect(sql).toContain("deleted_at is not null");
  });
});
