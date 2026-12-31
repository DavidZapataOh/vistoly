import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

/** The single unpaid radar charge of a group, created only after AIS verified an earlier date. */
export async function findPendingRadarOrder(admin: SupabaseClient<Database>, groupId: string) {
  const { data } = await admin
    .from("orders")
    .select("id, reference, amount_cop, people_count, created_at")
    .eq("group_id", groupId)
    .eq("kind", "radar")
    .eq("status", "pendiente")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}
