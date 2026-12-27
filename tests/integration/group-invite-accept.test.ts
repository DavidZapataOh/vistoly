import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { acceptGroupInvite, createGroupInvite } from "@/lib/groups/invites";
import { loadExpedienteHub, removeGroupMember } from "@/lib/expediente/service";
import { ensureOwnerWorkspace } from "@/lib/expediente/workspace";

vi.mock("server-only", () => ({}));

const OWNER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const COMPANION = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const OTHER = "cccccccc-cccc-cccc-cccc-cccccccccccc";

describe("group invite accept races and privacy hardening", () => {
  let memory: ReturnType<typeof createMemoryAdmin>;

  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memory = createMemoryAdmin({
      profiles: [
        { id: OWNER, email: "owner@example.com" },
        { id: COMPANION, email: "companion@example.com" },
        { id: OTHER, email: "other@example.com" },
      ],
    });
  });

  async function ownerInvite() {
    const admin = asAdminClient(memory);
    await ensureOwnerWorkspace(admin as never, OWNER, "owner@example.com");
    const created = await createGroupInvite(admin as never, OWNER, { invitedLabel: "Pareja" });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("invite_create_failed");
    return { admin, token: created.token, inviteId: created.invite.id };
  }

  it("lets only one concurrent accept claim a single-use token", async () => {
    const { admin, token } = await ownerInvite();
    const [first, second] = await Promise.all([
      acceptGroupInvite(admin as never, COMPANION, "companion@example.com", token),
      acceptGroupInvite(admin as never, OTHER, "other@example.com", token),
    ]);

    const outcomes = [first, second];
    const winners = outcomes.filter((result) => result.ok);
    const losers = outcomes.filter((result) => !result.ok);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0]).toMatchObject({ ok: false, status: 409 });

    const groupId = memory.tables.travel_groups[0]?.id;
    const members = memory.tables.group_members.filter((row) => row.group_id === groupId);
    expect(members).toHaveLength(2);
    expect(memory.tables.group_invites[0]?.accepted_by).toBeTruthy();
    expect(memory.tables.group_invites[0]?.accepted_traveler_id).toBeTruthy();
  });

  it("rejects accept when the invite is revoked after the initial read", async () => {
    const { token } = await ownerInvite();
    const admin = asAdminClient(memory);
    const racingAdmin = {
      ...admin,
      from(table: string) {
        const builder = admin.from(table);
        if (table !== "group_invites") return builder;
        const originalUpdate = builder.update.bind(builder);
        const originalThen = builder.then.bind(builder);
        let claiming = false;
        builder.update = (value: Record<string, unknown>) => {
          if (value.accepted_by && value.accepted_traveler_id === undefined) claiming = true;
          return originalUpdate(value);
        };
        builder.then = ((resolve: (value: { data: unknown; error: unknown }) => unknown) => {
          if (claiming) {
            claiming = false;
            const invite = memory.tables.group_invites[0];
            if (invite) invite.revoked_at = new Date().toISOString();
          }
          return originalThen(resolve as never);
        }) as typeof builder.then;
        return builder;
      },
    };

    const accepted = await acceptGroupInvite(racingAdmin as never, COMPANION, "companion@example.com", token);
    expect(accepted).toMatchObject({ ok: false, status: 409 });
    expect(memory.tables.group_members).toHaveLength(1);
    expect(memory.tables.group_invites[0]?.accepted_by).toBeNull();
    expect(memory.tables.travelers.filter((row) => row.owner_id === COMPANION)).toHaveLength(0);
  });

  it("returns conflict when the companion is already a group member", async () => {
    const { admin, token } = await ownerInvite();
    const first = await acceptGroupInvite(admin as never, COMPANION, "companion@example.com", token);
    expect(first.ok).toBe(true);

    const secondInvite = await createGroupInvite(admin as never, OWNER, { invitedLabel: "Otra vez" });
    expect(secondInvite.ok).toBe(true);
    if (!secondInvite.ok) throw new Error("second_invite_failed");

    const again = await acceptGroupInvite(
      admin as never,
      COMPANION,
      "companion@example.com",
      secondInvite.token,
    );
    expect(again).toMatchObject({ ok: false, status: 409 });
    expect(memory.tables.group_members).toHaveLength(2);
    expect(memory.tables.group_invites.find((row) => row.id === secondInvite.invite.id)?.accepted_by).toBeNull();
  });

  it("lets the group owner remove an invited adult without deleting their traveler", async () => {
    const { admin, token } = await ownerInvite();
    const accepted = await acceptGroupInvite(admin as never, COMPANION, "companion@example.com", token);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) throw new Error("accept_failed");

    const removed = await removeGroupMember(admin as never, OWNER, "owner@example.com", accepted.travelerId);
    expect(removed.ok).toBe(true);
    expect(memory.tables.group_members.some((row) => row.traveler_id === accepted.travelerId)).toBe(false);
    expect(memory.tables.travelers.some((row) => row.id === accepted.travelerId && row.owner_id === COMPANION)).toBe(
      true,
    );
    expect(memory.tables.applications.some((row) => row.traveler_id === accepted.travelerId)).toBe(true);
  });

  it("does not leak titular coherence flags to an adult companion", async () => {
    const { admin, token } = await ownerInvite();
    const ownerHub = await loadExpedienteHub(admin as never, OWNER, "owner@example.com");
    const titularApplication = memory.tables.applications.find(
      (row) => row.traveler_id === ownerHub.activeTravelerId,
    );
    expect(titularApplication?.id).toBeTruthy();
    memory.tables.coherence_flags.push({
      id: "flag-titular",
      application_id: titularApplication?.id,
      rule_id: "travel.purpose",
      source: "regla",
      severity: "roja",
      axis: "proposito",
      citation: "El propósito declarado no coincide con el itinerario.",
      resolved_at: null,
    });

    const accepted = await acceptGroupInvite(admin as never, COMPANION, "companion@example.com", token);
    expect(accepted.ok).toBe(true);

    const ownerFlags = await loadExpedienteHub(admin as never, OWNER, "owner@example.com");
    expect(ownerFlags.active?.flags.some((flag) => flag.citation?.includes("propósito declarado"))).toBe(true);

    const companionHub = await loadExpedienteHub(admin as never, COMPANION, "companion@example.com");
    const titular = companionHub.travelers.find((person) => person.role === "titular");
    expect(titular?.canReadAnswers).toBe(false);
    if (companionHub.active?.travelerId === ownerHub.activeTravelerId) {
      expect(companionHub.active.canReadAnswers).toBe(false);
      expect(companionHub.active.flags).toEqual([]);
    }
    expect(JSON.stringify(companionHub)).not.toContain("El propósito declarado no coincide");
    expect(JSON.stringify(companionHub)).not.toContain("travel.purpose");
  });
});
