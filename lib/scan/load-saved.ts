import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { decryptScannerAnswers } from "@/lib/expediente/crypto-answers";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { providerFor } from "@/lib/vault/keys";

import { parseScanAnswers } from "@/lib/visa-engine/parse-answers";
import type { ScanAnswers } from "@/lib/visa-engine/types";

type AdminClient = SupabaseClient<Database>;

export async function loadSavedScanAnswers(
  admin: AdminClient,
  userId: string,
): Promise<ScanAnswers | null> {
  const allowed = await hasPersonalDataConsent(admin, userId);
  if (!allowed) return null;

  const { data: traveler } = await admin
    .from("travelers")
    .select("id, dek_wrapped, dek_provider, dek_version")
    .eq("owner_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!traveler?.dek_wrapped) return null;

  const { data: application } = await admin
    .from("applications")
    .select("answers_enc")
    .eq("traveler_id", traveler.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!application?.answers_enc) return null;

  try {
    const dek = await providerFor(traveler.dek_provider).unwrapDek(traveler.dek_wrapped, {
      travelerId: traveler.id,
    });
    return parseScanAnswers(decryptScannerAnswers(application.answers_enc, dek));
  } catch {
    return null;
  }
}
