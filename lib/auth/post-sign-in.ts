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
  const { data: travelers, error: travelersError } = await admin
    .from("travelers")
    .select("id")
    .eq("owner_id", userId)
    .is("deleted_at", null);
  if (travelersError) throw travelersError;
  const travelerIds = (travelers ?? []).map((row) => row.id);
  if (travelerIds.length === 0) {
    return { hasDossier: false, hasDiagnosis: false };
  }

  const { data: applications, error: applicationsError } = await admin
    .from("applications")
    .select("status, answers_enc, ds160_enc")
    .in("traveler_id", travelerIds);
  if (applicationsError) throw applicationsError;
  // A companion was invited to fill a dossier, so the diagnosis is not their first step.
  const { data: invited, error: invitedError } = await admin
    .from("group_members")
    .select("traveler_id")
    .in("traveler_id", travelerIds)
    .eq("role", "acompanante")
    .limit(1);
  if (invitedError) throw invitedError;

  let hasDossier = (invited ?? []).length > 0;
  let hasDiagnosis = false;
  for (const application of applications ?? []) {
    if (application.answers_enc) hasDiagnosis = true;
    if (isDossierStatus(application.status) || application.ds160_enc) hasDossier = true;
  }
  return { hasDossier, hasDiagnosis };
}
