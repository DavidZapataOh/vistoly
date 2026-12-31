import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { groupHasPaidDs160Order } from "@/lib/ds160/service";

type AdminClient = SupabaseClient<Database>;

export const PAID_GROUP_MEMBERSHIP_LOCKED =
  "El grupo ya pagó. No puedes agregar, invitar ni quitar personas después del pago.";

export async function paidGroupMembershipLocked(
  admin: AdminClient,
  groupId: string,
): Promise<boolean> {
  return groupHasPaidDs160Order(admin, groupId);
}
