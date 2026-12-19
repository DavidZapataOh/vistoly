import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import type { QuoteMember } from "./types";

type AdminClient = SupabaseClient<Database>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function quoteMembersForGroup(admin: AdminClient, groupId: string): Promise<QuoteMember[]> {
  const { data: members } = await admin
    .from("group_members")
    .select("traveler_id, role")
    .eq("group_id", groupId);
  if (!members || members.length === 0) return [{ isSecondAttempt: false }];

  const travelerIds = members.map((member) => member.traveler_id);
  const { data: applications } = await admin
    .from("applications")
    .select("id, traveler_id, is_second_attempt, previous_application_id, status, created_at")
    .in("traveler_id", travelerIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  const latestByTraveler = new Map<string, NonNullable<typeof applications>[number]>();
  for (const application of applications ?? []) {
    if (!latestByTraveler.has(application.traveler_id)) {
      latestByTraveler.set(application.traveler_id, application);
    }
  }

  const previousIds = [...latestByTraveler.values()]
    .map((application) => application.previous_application_id)
    .filter((id): id is string => typeof id === "string" && UUID_RE.test(id));

  const previousById = new Map<string, { id: string; traveler_id: string; status: string }>();
  if (previousIds.length > 0) {
    const { data: previousApplications } = await admin
      .from("applications")
      .select("id, traveler_id, status")
      .in("id", previousIds);
    for (const previous of previousApplications ?? []) {
      previousById.set(previous.id, previous);
    }
  }

  const ordered = [...members].sort((a, b) => {
    if (a.role === "titular") return -1;
    if (b.role === "titular") return 1;
    return 0;
  });

  return ordered.map((member) => {
    const latest = latestByTraveler.get(member.traveler_id);
    const previous = latest?.previous_application_id
      ? previousById.get(latest.previous_application_id)
      : undefined;
    const verified =
      latest?.is_second_attempt === true &&
      Boolean(latest.previous_application_id) &&
      previous?.traveler_id === member.traveler_id &&
      previous.status === "negada_214b";
    return { isSecondAttempt: verified };
  });
}
