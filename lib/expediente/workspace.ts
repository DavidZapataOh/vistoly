import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApplicationStatus, Database, Json } from "@/lib/db/types";
import { attributeGroupFromRequest } from "@/lib/agencies/attribution";
import { SCAN_QUESTIONS, US_B1B2_CO_SCHEMA } from "@/lib/visa-engine/questions";
import {
  createPrimaryTraveler,
  ensureProfile,
  ensureTravelerDek,
  resolveOwnedTraveler,
  type TravelerRecord,
} from "@/lib/vault/travelers";

type AdminClient = SupabaseClient<Database>;

export type ApplicationRecord = {
  id: string;
  traveler_id: string;
  group_id: string;
  schema_id: string;
  schema_version: string;
  answers_enc: string | null;
  ds160_enc: string | null;
  ds160_progress: Json;
  axis_words: Json | null;
  status: ApplicationStatus;
  ceac_app_id_enc: string | null;
  last_activity_at: string;
  is_second_attempt: boolean;
  previous_application_id: string | null;
  interview_reported_at: string | null;
};

const APPLICATION_SELECT =
  "id, traveler_id, group_id, schema_id, schema_version, answers_enc, ds160_enc, ds160_progress, axis_words, status, ceac_app_id_enc, last_activity_at, is_second_attempt, previous_application_id, interview_reported_at";

let visaSchemaReady = false;

export async function ensureVisaSchema(admin: AdminClient) {
  if (visaSchemaReady) return;
  const { data } = await admin
    .from("visa_schemas")
    .select("id")
    .eq("id", US_B1B2_CO_SCHEMA.visa)
    .eq("version", US_B1B2_CO_SCHEMA.version)
    .maybeSingle();
  if (data) {
    visaSchemaReady = true;
    return;
  }
  await admin.from("visa_schemas").upsert(
    {
      id: US_B1B2_CO_SCHEMA.visa,
      version: US_B1B2_CO_SCHEMA.version,
      destination: "US",
      origin_packs: US_B1B2_CO_SCHEMA.originPacks,
      cards_json: SCAN_QUESTIONS as unknown as Json,
      rules_json: [] as unknown as Json,
    },
    { onConflict: "id,version" },
  );
  visaSchemaReady = true;
}

export async function ensureOwnerGroup(admin: AdminClient, userId: string) {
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
  if (!group) throw new Error("group_insert_failed");
  await attributeGroupFromRequest(admin, group.id);
  return group;
}

export async function resolveWorkspaceForUser(
  admin: AdminClient,
  userId: string,
  email: string | null,
  requestedTravelerId?: string | null,
): Promise<{ groupId: string; traveler: TravelerRecord }> {
  await ensureProfile(admin, userId, email);
  await ensureVisaSchema(admin);

  if (requestedTravelerId) {
    const requested = await resolveOwnedTraveler(admin, userId, requestedTravelerId);
    if (requested) {
      const { data: membership } = await admin
        .from("group_members")
        .select("group_id, traveler_id, role")
        .eq("traveler_id", requested.id)
        .limit(1)
        .maybeSingle();
      if (membership) {
        await ensureApplication(admin, requested.id, membership.group_id);
        return { groupId: membership.group_id, traveler: requested };
      }
    }
  }

  const { data: ownedGroup } = await admin
    .from("travel_groups")
    .select("id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (ownedGroup) {
    const existing = await loadExistingOwnerWorkspace(admin, userId, ownedGroup.id);
    if (existing) return existing;
    return ensureOwnerWorkspace(admin, userId, email);
  }

  const { data: ownedTravelers } = await admin
    .from("travelers")
    .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
    .eq("owner_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  for (const traveler of ownedTravelers ?? []) {
    const { data: membership } = await admin
      .from("group_members")
      .select("group_id, traveler_id, role")
      .eq("traveler_id", traveler.id)
      .eq("role", "acompanante")
      .limit(1)
      .maybeSingle();
    if (membership) {
      await ensureApplication(admin, traveler.id, membership.group_id);
      return { groupId: membership.group_id, traveler };
    }
  }

  return ensureOwnerWorkspace(admin, userId, email);
}

async function loadExistingOwnerWorkspace(
  admin: AdminClient,
  userId: string,
  groupId: string,
): Promise<{ groupId: string; traveler: TravelerRecord } | null> {
  const traveler = await resolveOwnedTraveler(admin, userId);
  if (!traveler) return null;
  const { data: membership } = await admin
    .from("group_members")
    .select("traveler_id")
    .eq("group_id", groupId)
    .eq("traveler_id", traveler.id)
    .maybeSingle();
  if (!membership) return null;
  const { data: application } = await admin
    .from("applications")
    .select("id")
    .eq("traveler_id", traveler.id)
    .eq("group_id", groupId)
    .limit(1)
    .maybeSingle();
  if (!application) return null;
  return { groupId, traveler };
}

export async function ensureOwnerWorkspace(
  admin: AdminClient,
  userId: string,
  email: string | null,
): Promise<{ groupId: string; traveler: TravelerRecord }> {
  await ensureProfile(admin, userId, email);
  await ensureVisaSchema(admin);
  let traveler = await resolveOwnedTraveler(admin, userId);
  if (!traveler) {
    traveler = await createPrimaryTraveler(admin, userId);
  }
  const group = await ensureOwnerGroup(admin, userId);
  await admin.from("group_members").upsert(
    {
      group_id: group.id,
      traveler_id: traveler.id,
      role: "titular",
    },
    { onConflict: "group_id,traveler_id" },
  );
  await ensureApplication(admin, traveler.id, group.id);
  return { groupId: group.id, traveler };
}

export async function ensureApplication(
  admin: AdminClient,
  travelerId: string,
  groupId: string,
): Promise<ApplicationRecord> {
  const { data: existing } = await admin
    .from("applications")
    .select(APPLICATION_SELECT)
    .eq("traveler_id", travelerId)
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) return existing as ApplicationRecord;

  const created = await admin
    .from("applications")
    .insert({
      traveler_id: travelerId,
      group_id: groupId,
      schema_id: US_B1B2_CO_SCHEMA.visa,
      schema_version: US_B1B2_CO_SCHEMA.version,
    })
    .select(APPLICATION_SELECT)
    .single();
  if (created.error || !created.data) throw new Error("application_insert_failed");
  return created.data as ApplicationRecord;
}

export async function transitionStatus(
  admin: AdminClient,
  applicationId: string,
  from: ApplicationStatus,
  to: ApplicationStatus,
): Promise<ApplicationRecord | null> {
  // Call rpc as a method so supabase-js keeps `this` bound to the client.
  const result = await admin.rpc("transition_application_status", {
    p_application_id: applicationId,
    p_from: from,
    p_to: to,
  });
  if (result.error || !result.data) return null;
  return result.data as ApplicationRecord;
}

export async function reopenUnpaidDs160(
  admin: AdminClient,
  applicationId: string,
): Promise<ApplicationRecord | null> {
  const result = await admin.rpc("reopen_unpaid_ds160", {
    p_application_id: applicationId,
  });
  if (result.error || !result.data) return null;
  return result.data as ApplicationRecord;
}

export async function ensureExpedienteStatus(admin: AdminClient, application: ApplicationRecord) {
  if (application.status !== "escaner") return application;
  const transitioned = await transitionStatus(admin, application.id, "escaner", "expediente");
  return transitioned ?? application;
}

export async function loadTravelerRecord(admin: AdminClient, travelerId: string): Promise<TravelerRecord | null> {
  const { data } = await admin
    .from("travelers")
    .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
    .eq("id", travelerId)
    .maybeSingle();
  if (!data || data.deleted_at) return null;
  return data;
}

export async function unwrapOwnedDek(admin: AdminClient, traveler: TravelerRecord) {
  return ensureTravelerDek(admin, traveler);
}

export function newTravelerId() {
  return randomUUID();
}
