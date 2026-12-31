import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

export async function hasPersonalDataConsent(
  supabaseAdmin: AdminClient,
  subjectId: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("consent_logs")
    .select("granted")
    .eq("subject_id", subjectId)
    .eq("purpose", "datos_personales")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return false;
  return data.granted === true;
}
