import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { SENSITIVE_DATA_TEXT_VERSION } from "@/lib/vault/consent";

type AdminClient = SupabaseClient<Database>;

export async function hasCurrentSensitiveConsent(
  supabaseAdmin: AdminClient,
  subjectId: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("consent_logs")
    .select("granted, text_version")
    .eq("subject_id", subjectId)
    .eq("purpose", "datos_sensibles")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return false;
  return data.granted === true && data.text_version === SENSITIVE_DATA_TEXT_VERSION;
}

export async function hasMinorRepresentationConsent(
  supabaseAdmin: AdminClient,
  guardianSubjectId: string,
  minorTravelerId: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("consent_logs")
    .select("granted, traveler_id")
    .eq("subject_id", guardianSubjectId)
    .eq("purpose", "menor_representado")
    .eq("traveler_id", minorTravelerId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return false;
  return data.granted === true && data.traveler_id === minorTravelerId;
}
