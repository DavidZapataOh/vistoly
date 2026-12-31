import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { ensureApplication, ensureExpedienteStatus, newTravelerId } from "@/lib/expediente/workspace";
import { generateDek } from "@/lib/vault/crypto";
import { activeProvider } from "@/lib/vault/keys";
import { ensureProfile } from "@/lib/vault/travelers";
import { PAID_GROUP_MEMBERSHIP_LOCKED, paidGroupMembershipLocked } from "@/lib/payments/group-lock";
import { supersedePendingPaymentLinks } from "@/lib/payments/supersede-link";

type AdminClient = SupabaseClient<Database>;

export const MAX_GROUP_MEMBERS = 6;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const INVITE_TOKEN_BYTES = 32;

export type InviteRecord = {
  id: string;
  group_id: string;
  invited_by: string;
  token_hash: string;
  role: "acompanante";
  invited_label: string | null;
  accepted_by: string | null;
  accepted_traveler_id: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
};

export type PublicInvite = {
  id: string;
  invitedLabel: string | null;
  expiresAt: string;
  accepted: boolean;
  revoked: boolean;
  createdAt: string;
};

export type GroupMemberProgress = {
  groupId: string;
  travelerId: string;
  role: string;
  isMinor: boolean;
  displayName: string;
  applicationStatus: string | null;
  completionPercent: number;
  updatedAt: string;
};

export function generateInviteToken(): string {
  return randomBytes(INVITE_TOKEN_BYTES).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function inviteExpiresAt(now = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_MS);
}

export function isInviteExpired(expiresAt: string, now = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime();
}

export function remainingCapacity(memberCount: number): number {
  return Math.max(0, MAX_GROUP_MEMBERS - memberCount);
}

export function canAddMember(memberCount: number): boolean {
  return memberCount < MAX_GROUP_MEMBERS;
}

export function publicInvite(row: InviteRecord): PublicInvite {
  return {
    id: row.id,
    invitedLabel: row.invited_label,
    expiresAt: row.expires_at,
    accepted: Boolean(row.accepted_by),
    revoked: Boolean(row.revoked_at),
    createdAt: row.created_at,
  };
}

export function adultPrivacyCopy(): string {
  return "Tus respuestas y pasaporte son privados; el titular del grupo solo ve tu porcentaje de avance";
}

async function ownerGroupId(admin: AdminClient, userId: string): Promise<string | null> {
  const { data } = await admin
    .from("travel_groups")
    .select("id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

async function memberCount(admin: AdminClient, groupId: string): Promise<number> {
  const { data } = await admin.from("group_members").select("traveler_id").eq("group_id", groupId);
  return (data ?? []).length;
}

export async function listGroupInvites(admin: AdminClient, userId: string) {
  const groupId = await ownerGroupId(admin, userId);
  if (!groupId) return { ok: false as const, status: 404, error: "Grupo no encontrado" };

  const { data } = await admin
    .from("group_invites")
    .select(
      "id, group_id, invited_by, token_hash, role, invited_label, accepted_by, accepted_traveler_id, expires_at, revoked_at, created_at",
    )
    .eq("group_id", groupId)
    .order("created_at", { ascending: false });

  return {
    ok: true as const,
    groupId,
    invites: ((data ?? []) as InviteRecord[]).map(publicInvite),
    memberCount: await memberCount(admin, groupId),
    capacity: MAX_GROUP_MEMBERS,
  };
}

export async function createGroupInvite(
  admin: AdminClient,
  userId: string,
  input: { invitedLabel?: string | null },
) {
  const groupId = await ownerGroupId(admin, userId);
  if (!groupId) return { ok: false as const, status: 404, error: "Grupo no encontrado" };
  if (await paidGroupMembershipLocked(admin, groupId)) {
    return { ok: false as const, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED };
  }

  const count = await memberCount(admin, groupId);
  if (!canAddMember(count)) {
    return { ok: false as const, status: 400, error: "Un grupo admite máximo 6 personas" };
  }

  const token = generateInviteToken();
  const tokenHash = hashInviteToken(token);
  const expiresAt = inviteExpiresAt().toISOString();
  const label = input.invitedLabel?.trim() ? input.invitedLabel.trim().slice(0, 80) : null;

  const inserted = await admin
    .from("group_invites")
    .insert({
      group_id: groupId,
      invited_by: userId,
      token_hash: tokenHash,
      role: "acompanante",
      invited_label: label,
      expires_at: expiresAt,
    })
    .select(
      "id, group_id, invited_by, token_hash, role, invited_label, accepted_by, accepted_traveler_id, expires_at, revoked_at, created_at",
    )
    .single();

  if (inserted.error || !inserted.data) {
    return { ok: false as const, status: 500, error: "No se pudo crear la invitación" };
  }

  return {
    ok: true as const,
    token,
    inviteUrl: `/grupo/invitacion/${token}`,
    invite: publicInvite(inserted.data as InviteRecord),
    memberCount: count,
    capacity: MAX_GROUP_MEMBERS,
  };
}

export async function revokeGroupInvite(admin: AdminClient, userId: string, inviteId: string) {
  const groupId = await ownerGroupId(admin, userId);
  if (!groupId) return { ok: false as const, status: 404, error: "Grupo no encontrado" };

  const { data: invite } = await admin
    .from("group_invites")
    .select("id, group_id, accepted_by, revoked_at")
    .eq("id", inviteId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (!invite) return { ok: false as const, status: 404, error: "Invitación no encontrada" };
  if (invite.accepted_by) {
    return { ok: false as const, status: 400, error: "Esta invitación ya fue aceptada" };
  }
  if (invite.revoked_at) {
    return { ok: true as const, inviteId };
  }

  const { error } = await admin
    .from("group_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", inviteId)
    .eq("group_id", groupId);
  if (error) return { ok: false as const, status: 500, error: "No se pudo revocar la invitación" };
  return { ok: true as const, inviteId };
}

export async function loadInvitePreview(admin: AdminClient, token: string) {
  const tokenHash = hashInviteToken(token);
  const { data: invite } = await admin
    .from("group_invites")
    .select("id, group_id, invited_label, expires_at, revoked_at, accepted_by")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!invite) return { ok: false as const, status: 404, error: "Invitación no encontrada" };
  if (invite.revoked_at) return { ok: false as const, status: 410, error: "Esta invitación fue revocada" };
  if (invite.accepted_by) return { ok: false as const, status: 409, error: "Esta invitación ya fue aceptada" };
  if (isInviteExpired(invite.expires_at)) {
    return { ok: false as const, status: 410, error: "Esta invitación venció" };
  }

  return {
    ok: true as const,
    invitedLabel: invite.invited_label,
    expiresAt: invite.expires_at,
    privacyCopy: adultPrivacyCopy(),
  };
}

export async function acceptGroupInvite(
  admin: AdminClient,
  userId: string,
  email: string | null,
  token: string,
) {
  await ensureProfile(admin, userId, email);
  const tokenHash = hashInviteToken(token);
  const { data: invite } = await admin
    .from("group_invites")
    .select(
      "id, group_id, invited_by, token_hash, role, invited_label, accepted_by, accepted_traveler_id, expires_at, revoked_at, created_at",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!invite) return { ok: false as const, status: 404, error: "Invitación no encontrada" };
  if (invite.revoked_at) return { ok: false as const, status: 410, error: "Esta invitación fue revocada" };
  if (invite.accepted_by) return { ok: false as const, status: 409, error: "Esta invitación ya fue aceptada" };
  if (isInviteExpired(invite.expires_at)) {
    return { ok: false as const, status: 410, error: "Esta invitación venció" };
  }

  const { data: group } = await admin
    .from("travel_groups")
    .select("id, owner_id")
    .eq("id", invite.group_id)
    .maybeSingle();
  if (!group) return { ok: false as const, status: 404, error: "Grupo no encontrado" };
  if (await paidGroupMembershipLocked(admin, group.id)) {
    return { ok: false as const, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED };
  }
  if (group.owner_id === userId) {
    return { ok: false as const, status: 400, error: "El titular no puede aceptar su propia invitación" };
  }

  if (await userIsGroupMember(admin, group.id, userId)) {
    return { ok: false as const, status: 409, error: "Ya perteneces a este grupo" };
  }

  const count = await memberCount(admin, group.id);
  if (!canAddMember(count)) {
    return { ok: false as const, status: 400, error: "Un grupo admite máximo 6 personas" };
  }

  const claimed = await admin
    .from("group_invites")
    .update({ accepted_by: userId })
    .eq("id", invite.id)
    .is("accepted_by", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id");
  if (claimed.error || !claimed.data?.length) {
    return { ok: false as const, status: 409, error: "Esta invitación ya no está disponible" };
  }

  const travelerId = newTravelerId();
  const releaseClaim = async () => {
    await admin
      .from("group_invites")
      .update({ accepted_by: null, accepted_traveler_id: null })
      .eq("id", invite.id)
      .eq("accepted_by", userId);
  };

  try {
    const provider = activeProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId });
    const created = await admin
      .from("travelers")
      .insert({
        id: travelerId,
        owner_id: userId,
        dek_wrapped: wrapped.wrapped,
        dek_provider: wrapped.provider,
        dek_version: wrapped.version,
      })
      .select("id")
      .single();
    if (created.error || !created.data) {
      await releaseClaim();
      return { ok: false as const, status: 500, error: "No se pudo crear tu expediente" };
    }

    const memberInsert = await admin.from("group_members").insert({
      group_id: group.id,
      traveler_id: travelerId,
      role: "acompanante",
      is_minor: false,
      guardian_traveler_id: null,
    });
    if (memberInsert.error) {
      await admin.from("travelers").delete().eq("id", travelerId);
      await releaseClaim();
      const message = memberInsert.error.message ?? "";
      if (message.includes("6 members") || message.includes("máximo 6") || message.includes("at most 6")) {
        return { ok: false as const, status: 400, error: "Un grupo admite máximo 6 personas" };
      }
      return { ok: false as const, status: 500, error: "No se pudo unir al grupo" };
    }

    const application = await ensureApplication(admin, travelerId, group.id);
    await ensureExpedienteStatus(admin, application);
    await supersedePendingPaymentLinks(admin, group.id);

    const linked = await admin
      .from("group_invites")
      .update({ accepted_traveler_id: travelerId })
      .eq("id", invite.id)
      .eq("accepted_by", userId)
      .select("id");
    if (linked.error || !linked.data?.length) {
      await admin.from("applications").delete().eq("traveler_id", travelerId).eq("group_id", group.id);
      await admin.from("group_members").delete().eq("group_id", group.id).eq("traveler_id", travelerId);
      await admin.from("travelers").delete().eq("id", travelerId);
      await releaseClaim();
      return { ok: false as const, status: 500, error: "No se pudo aceptar la invitación" };
    }

    return {
      ok: true as const,
      groupId: group.id,
      travelerId,
      redirectTo: `/expediente?viajero=${travelerId}`,
    };
  } catch (error) {
    await admin.from("applications").delete().eq("traveler_id", travelerId).eq("group_id", group.id);
    await admin.from("group_members").delete().eq("group_id", group.id).eq("traveler_id", travelerId);
    await admin.from("travelers").delete().eq("id", travelerId);
    await releaseClaim();
    throw error;
  }
}

async function userIsGroupMember(admin: AdminClient, groupId: string, userId: string): Promise<boolean> {
  const { data: members } = await admin.from("group_members").select("traveler_id").eq("group_id", groupId);
  for (const member of members ?? []) {
    const { data: traveler } = await admin
      .from("travelers")
      .select("id, owner_id")
      .eq("id", member.traveler_id)
      .maybeSingle();
    if (traveler?.owner_id === userId) return true;
  }
  return false;
}

export async function loadGroupMemberProgress(
  admin: AdminClient,
  groupId: string,
): Promise<GroupMemberProgress[]> {
  const [{ data: members }, { data: invites }, { data: applications }] = await Promise.all([
    admin.from("group_members").select("group_id, traveler_id, role, is_minor, created_at").eq("group_id", groupId),
    admin.from("group_invites").select("accepted_traveler_id, invited_label").eq("group_id", groupId),
    admin
      .from("applications")
      .select("traveler_id, status, ds160_progress, last_activity_at, created_at")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false }),
  ]);

  const labels = new Map(
    (invites ?? [])
      .filter((row) => row.accepted_traveler_id)
      .map((row) => [row.accepted_traveler_id as string, row.invited_label]),
  );
  const latestByTraveler = new Map<string, NonNullable<typeof applications>[number]>();
  for (const application of applications ?? []) {
    if (!latestByTraveler.has(application.traveler_id)) latestByTraveler.set(application.traveler_id, application);
  }

  return (members ?? []).map((member) => {
    const application = latestByTraveler.get(member.traveler_id);
    const chaptersDone = Number((application?.ds160_progress as { chapters_done?: number } | null)?.chapters_done ?? 0);
    const chaptersTotal = Number((application?.ds160_progress as { chapters_total?: number } | null)?.chapters_total ?? 10);
    const displayName =
      member.role === "titular"
        ? "Titular"
        : member.is_minor
          ? "Menor"
          : labels.get(member.traveler_id)?.trim() || "Acompañante";
    return {
      groupId: member.group_id,
      travelerId: member.traveler_id,
      role: member.role,
      isMinor: member.is_minor,
      displayName,
      applicationStatus: application?.status ?? null,
      completionPercent: chaptersTotal <= 0 ? 0 : Math.min(100, Math.round((chaptersDone / chaptersTotal) * 100)),
      updatedAt: application?.last_activity_at ?? member.created_at,
    };
  });
}
