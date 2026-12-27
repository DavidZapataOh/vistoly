import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { generateDek } from "@/lib/vault/crypto";
import { activeProvider, providerFor } from "@/lib/vault/keys";
import { attributeGroupFromRequest } from "@/lib/agencies/attribution";

type AdminClient = SupabaseClient<Database>;

export type TravelerRecord = {
  id: string;
  owner_id: string;
  dek_wrapped: string | null;
  dek_provider: "env" | "kms";
  dek_version: number;
  keep_vault: boolean;
  deleted_at: string | null;
};

export async function ensureProfile(admin: AdminClient, userId: string, email: string | null) {
  const { data: profile } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
  if (!profile) {
    const { error } = await admin.from("profiles").insert({ id: userId, email });
    if (error) throw new Error("profile_insert_failed");
  }
}

export async function resolveOwnedTraveler(
  admin: AdminClient,
  userId: string,
  travelerId?: string,
): Promise<TravelerRecord | null> {
  if (travelerId) {
    const { data } = await admin
      .from("travelers")
      .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
      .eq("id", travelerId)
      .maybeSingle();
    if (!data || data.owner_id !== userId || data.deleted_at) return null;
    return data;
  }

  const { data } = await admin
    .from("travelers")
    .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
    .eq("owner_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

export async function createPrimaryTraveler(
  admin: AdminClient,
  userId: string,
): Promise<TravelerRecord> {
  const travelerId = randomUUID();
  const provider = activeProvider();
  const dek = generateDek();
  const wrapped = await provider.wrapDek(dek, { travelerId });
  const { data, error } = await admin
    .from("travelers")
    .insert({
      id: travelerId,
      owner_id: userId,
      dek_wrapped: wrapped.wrapped,
      dek_provider: wrapped.provider,
      dek_version: wrapped.version,
    })
    .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
    .single();
  if (error || !data) throw new Error("traveler_insert_failed");

  let { data: group } = await admin
    .from("travel_groups")
    .select("id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!group) {
    const created = await admin.from("travel_groups").insert({ owner_id: userId }).select("id").single();
    group = created.data;
  }
  if (group) {
    await admin.from("group_members").upsert({
      group_id: group.id,
      traveler_id: data.id,
      role: "titular",
    });
    await attributeGroupFromRequest(admin, group.id);
  }
  return data;
}

export async function unwrapTravelerDek(traveler: TravelerRecord): Promise<Buffer> {
  if (!traveler.dek_wrapped) {
    throw new Error("Traveler DEK is missing");
  }
  const provider = providerFor(traveler.dek_provider);
  return provider.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
}

export async function ensureTravelerDek(
  admin: AdminClient,
  traveler: TravelerRecord,
): Promise<{ traveler: TravelerRecord; dek: Buffer }> {
  if (traveler.dek_wrapped) {
    return { traveler, dek: await unwrapTravelerDek(traveler) };
  }
  const provider = activeProvider();
  const dek = generateDek();
  const wrapped = await provider.wrapDek(dek, { travelerId: traveler.id });
  const { data, error } = await admin
    .from("travelers")
    .update({
      dek_wrapped: wrapped.wrapped,
      dek_provider: wrapped.provider,
      dek_version: wrapped.version,
    })
    .eq("id", traveler.id)
    .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
    .single();
  if (error || !data) throw new Error("traveler_dek_update_failed");
  return { traveler: data, dek };
}

export async function travelerIsMinor(admin: AdminClient, travelerId: string): Promise<boolean> {
  const { data } = await admin
    .from("group_members")
    .select("is_minor, guardian_traveler_id")
    .eq("traveler_id", travelerId)
    .eq("is_minor", true)
    .limit(1)
    .maybeSingle();
  return data?.is_minor === true;
}
