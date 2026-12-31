import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { fetchAllPages } from "@/lib/db/pagination";

type AdminClient = SupabaseClient<Database>;

const UNFULFILLED_DS160_STATUSES = ["escaner", "expediente", "ds160_listo"] as const;

export async function fulfillUnfulfilledPaidOrders(admin: AdminClient): Promise<{
  paidOrders: number;
  applicationsUpdated: number;
  radarOrders: number;
}> {
  const paidOrders = await fetchAllPages<{ id: string; group_id: string; people_count: number }>((from, to) =>
    admin
      .from("orders")
      .select("id, group_id, people_count")
      .eq("kind", "ds160")
      .eq("status", "pagado")
      .order("created_at", { ascending: true })
      .range(from, to),
  );
  const paidPeopleByGroup = new Map<string, number>();
  for (const order of paidOrders) {
    paidPeopleByGroup.set(order.group_id, order.people_count);
  }
  const groupIds = [...paidPeopleByGroup.keys()];

  let applicationsUpdated = 0;
  for (let index = 0; index < groupIds.length; index += 200) {
    const batch = groupIds.slice(index, index + 200);
    if (batch.length === 0) continue;
    const { data: members } = await admin.from("group_members").select("group_id, traveler_id").in("group_id", batch);
    const membersByGroup = new Map<string, string[]>();
    for (const member of members ?? []) {
      const list = membersByGroup.get(member.group_id) ?? [];
      list.push(member.traveler_id);
      membersByGroup.set(member.group_id, list);
    }
    const eligibleTravelerIds: string[] = [];
    for (const groupId of batch) {
      const travelerIds = membersByGroup.get(groupId) ?? [];
      const paidPeople = paidPeopleByGroup.get(groupId) ?? 0;
      if (travelerIds.length === 0 || travelerIds.length !== paidPeople) continue;
      eligibleTravelerIds.push(...travelerIds);
    }
    if (eligibleTravelerIds.length === 0) continue;
    const { data: applications } = await admin
      .from("applications")
      .select("id")
      .in("group_id", batch)
      .in("traveler_id", eligibleTravelerIds)
      .in("status", [...UNFULFILLED_DS160_STATUSES]);
    for (const application of applications ?? []) {
      const { error } = await admin
        .from("applications")
        .update({ status: "pagado" })
        .eq("id", application.id)
        .in("status", [...UNFULFILLED_DS160_STATUSES]);
      if (!error) applicationsUpdated += 1;
    }
  }

  const paidRadar = await fetchAllPages<{ id: string; group_id: string }>((from, to) =>
    admin
      .from("orders")
      .select("id, group_id")
      .eq("kind", "radar")
      .eq("status", "pagado")
      .order("created_at", { ascending: true })
      .range(from, to),
  );
  for (const order of paidRadar) {
    await admin
      .from("travel_groups")
      .update({ radar_paid_at: new Date().toISOString() })
      .eq("id", order.group_id)
      .is("radar_paid_at", null);
  }

  return { paidOrders: paidOrders.length, applicationsUpdated, radarOrders: paidRadar.length };
}
