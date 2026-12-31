import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApplicationStatus, Database } from "@/lib/db/types";
import { readOptionalNextPath } from "@/lib/auth/next-path";

type AdminClient = SupabaseClient<Database>;

export type AccountProgress = {
  hasDossier: boolean;
  hasDiagnosis: boolean;
};

export function resolvePostSignInPath(input: {
  next?: string | null;
  origin?: string;
  hasDossier: boolean;
  hasDiagnosis: boolean;
}): string {
  const next = readOptionalNextPath(input.next, input.origin);
  if (next) return next;
  if (input.hasDossier) return "/expediente";
  if (input.hasDiagnosis) return "/resultado";
  return "/escaner";
}

function isDossierStatus(status: ApplicationStatus | string | null | undefined): boolean {
  return Boolean(status && status !== "escaner");
}

export async function loadAccountProgress(admin: AdminClient, userId: string): Promise<AccountProgress> {
  const { data: travelers } = await admin
    .from("travelers")
    .select("id")
    .eq("owner_id", userId)
    .is("deleted_at", null);
  const travelerIds = (travelers ?? []).map((row) => row.id);
  if (travelerIds.length === 0) {
    return { hasDossier: false, hasDiagnosis: false };
  }

  const { data: applications } = await admin
    .from("applications")
    .select("status, answers_enc, ds160_enc")
    .in("traveler_id", travelerIds);

  let hasDossier = false;
  let hasDiagnosis = false;
  for (const application of applications ?? []) {
    if (application.answers_enc) hasDiagnosis = true;
    if (isDossierStatus(application.status) || application.ds160_enc) hasDossier = true;
  }
  return { hasDossier, hasDiagnosis };
}
