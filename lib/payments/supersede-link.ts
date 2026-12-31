import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

/** Drop a pending DS-160 Bold link after the group size or price changes. The old link may still be paid; a mismatch then goes to revision. The radar price is flat per group, so its link stays valid. */
export async function supersedePendingPaymentLinks(admin: AdminClient, groupId: string): Promise<void> {
  await admin
    .from("orders")
    .update({ payment_link: null })
    .eq("group_id", groupId)
    .eq("kind", "ds160")
    .eq("status", "pendiente");
}
