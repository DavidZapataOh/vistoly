import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApplicationStatus, Database, Json } from "@/lib/db/types";
import { canReadTravelerAnswers } from "@/lib/expediente/access";
import {
  ensureApplication,
  resolveWorkspaceForUser,
  loadTravelerRecord,
  transitionStatus,
  type ApplicationRecord,
} from "@/lib/expediente/workspace";

type AdminClient = SupabaseClient<Database>;

type MemberRow = {
  traveler_id: string;
  role: "titular" | "acompanante";
  is_minor: boolean;
};

async function requireOwnedTraveler(admin: AdminClient, userId: string, travelerId: string) {
  const workspace = await resolveWorkspaceForUser(admin, userId, null, travelerId);
  const { data: members } = await admin
    .from("group_members")
    .select("traveler_id, role, is_minor")
    .eq("group_id", workspace.groupId);
  const member = ((members ?? []) as MemberRow[]).find((item) => item.traveler_id === travelerId);
  if (!member) return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!canReadTravelerAnswers(member, { travelerOwnerId: traveler?.owner_id ?? null, userId })) {
    return { ok: false as const, status: 403, error: "No puedes reportar el resultado de otro adulto" };
  }
  if (!traveler || traveler.owner_id !== userId) {
    return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  }
  const application = await ensureApplication(admin, travelerId, workspace.groupId);
  return { ok: true as const, workspace, member, traveler, application };
}

async function moveToInterviewIfNeeded(admin: AdminClient, application: ApplicationRecord) {
  if (application.status === "firmado") {
    const moved = await transitionStatus(admin, application.id, "firmado", "entrevista");
    return moved ?? application;
  }
  return application;
}

export async function reportInterviewOutcome(
  admin: AdminClient,
  userId: string,
  travelerId: string,
  input: { outcome: "aprobada" | "negada_214b"; interviewDate?: string },
) {
  const access = await requireOwnedTraveler(admin, userId, travelerId);
  if (!access.ok) return access;

  const application = await moveToInterviewIfNeeded(admin, access.application);
  if (application.status === input.outcome) {
    return { ok: true as const, status: application.status, travelerId };
  }

  const from = application.status;
  if (from !== "entrevista" && from !== "firmado") {
    return { ok: false as const, status: 409, error: "outcome_unavailable", currentStatus: from };
  }

  const transitioned = await transitionStatus(admin, application.id, from, input.outcome);
  if (!transitioned) {
    return { ok: false as const, status: 409, error: "transition_failed" };
  }

  const reportedAt = input.interviewDate && !Number.isNaN(Date.parse(input.interviewDate))
    ? new Date(input.interviewDate).toISOString()
    : new Date().toISOString();

  await admin
    .from("applications")
    .update({
      interview_reported_at: reportedAt,
      last_activity_at: new Date().toISOString(),
    })
    .eq("id", application.id);

  await admin.from("event_logs").insert({
    application_id: application.id,
    type: "interview_outcome_reported",
    payload_min: { outcome: input.outcome } as unknown as Json,
  });

  return { ok: true as const, status: input.outcome as ApplicationStatus, travelerId };
}

export async function startSecondAttempt(admin: AdminClient, userId: string, travelerId: string) {
  const access = await requireOwnedTraveler(admin, userId, travelerId);
  if (!access.ok) return access;

  if (access.application.status !== "negada_214b") {
    return { ok: false as const, status: 409, error: "second_attempt_unavailable" };
  }

  const { data: existing } = await admin
    .from("applications")
    .select("id, status, is_second_attempt, previous_application_id")
    .eq("traveler_id", travelerId)
    .eq("previous_application_id", access.application.id)
    .eq("is_second_attempt", true)
    .maybeSingle();
  if (existing) {
    return {
      ok: true as const,
      applicationId: existing.id,
      status: existing.status,
      alreadyStarted: true as const,
    };
  }

  const previous = access.application;
  const created = await admin
    .from("applications")
    .insert({
      traveler_id: travelerId,
      group_id: access.workspace.groupId,
      schema_id: previous.schema_id,
      schema_version: previous.schema_version,
      answers_enc: previous.answers_enc,
      ds160_enc: previous.ds160_enc,
      ds160_progress: previous.ds160_progress,
      axis_words: previous.axis_words,
      status: "expediente",
      is_second_attempt: true,
      previous_application_id: previous.id,
    })
    .select("id, status")
    .single();

  if (created.error || !created.data) {
    return { ok: false as const, status: 500, error: "No se pudo iniciar el segundo intento" };
  }

  await admin.from("event_logs").insert({
    application_id: created.data.id,
    type: "second_attempt_started",
    payload_min: { previous_status: "negada_214b" } as unknown as Json,
  });

  return {
    ok: true as const,
    applicationId: created.data.id,
    status: created.data.status,
    alreadyStarted: false as const,
  };
}

export async function loadOutcomeCards(admin: AdminClient, userId: string) {
  const workspace = await resolveWorkspaceForUser(admin, userId, null);
  const { data: members } = await admin
    .from("group_members")
    .select("traveler_id, role, is_minor")
    .eq("group_id", workspace.groupId);

  const cards = [];
  for (const member of (members ?? []) as MemberRow[]) {
    const traveler = await loadTravelerRecord(admin, member.traveler_id);
    if (!canReadTravelerAnswers(member, { travelerOwnerId: traveler?.owner_id ?? null, userId })) continue;
    const application = await ensureApplication(admin, member.traveler_id, workspace.groupId);
    cards.push({
      travelerId: member.traveler_id,
      status: application.status,
      isSecondAttempt: application.is_second_attempt === true,
      canReportOutcome: application.status === "firmado" || application.status === "entrevista",
      canStartSecondAttempt: application.status === "negada_214b",
    });
  }
  return { travelers: cards };
}
