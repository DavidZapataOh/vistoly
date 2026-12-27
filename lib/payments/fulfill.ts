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
  const paidOrders = await fetchAllPages<{ id: string; group_id: string }>((from, to) =>
    admin
      .from("orders")
      .select("id, group_id")
      .eq("kind", "ds160")
      .eq("status", "pagado")
      .order("created_at", { ascending: true })
      .range(from, to),
  );
  const groupIds = [...new Set(paidOrders.map((row) => row.group_id))];

  let applicationsUpdated = 0;
  for (let index = 0; index < groupIds.length; index += 200) {
    const batch = groupIds.slice(index, index + 200);
    if (batch.length === 0) continue;
    const { data: applications } = await admin
      .from("applications")
      .select("id")
      .in("group_id", batch)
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
