import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { RADAR_MANDATE_VERSION } from "./mandate-copy";

export { RADAR_MANDATE_TEXT, RADAR_MANDATE_VERSION } from "./mandate-copy";

type AdminClient = SupabaseClient<Database>;

export async function hasActiveRadarMandate(
  admin: AdminClient,
  subjectId: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("consent_logs")
    .select("granted, text_version")
    .eq("subject_id", subjectId)
    .eq("purpose", "radar_mandato")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return false;
  return data.granted === true && data.text_version === RADAR_MANDATE_VERSION;
}
