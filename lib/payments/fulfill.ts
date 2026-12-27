import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { fetchAllPages } from "@/lib/db/pagination";

type AdminClient = SupabaseClient<Database>;

const UNFULFILLED_DS160_STATUSES = ["escaner", "expediente", "ds160_listo"] as const;

export async function fulfillUnfulfilledPaidOrders(admin: AdminClient): Promise<{
  paidOrders: number;
  applicationsUpdated: number;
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

  let applicationsUpdated = 0;
  for (const order of paidOrders) {
    const { data: applications } = await admin
      .from("applications")
      .select("id, status")
      .eq("group_id", order.group_id)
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

  return { paidOrders: paidOrders.length, applicationsUpdated };
}
