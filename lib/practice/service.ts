import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { canReadTravelerAnswers } from "@/lib/expediente/access";
import { decryptDs160Answers, decryptScannerAnswers } from "@/lib/expediente/crypto-answers";
import {
  ensureApplication,
  ensureExpedienteStatus,
  resolveWorkspaceForUser,
  loadTravelerRecord,
  unwrapOwnedDek,
} from "@/lib/expediente/workspace";
import { hasCurrentSensitiveConsent } from "@/lib/vault/sensitive-consent";
import { decryptVaultCiphertext } from "@/lib/vault/decrypt-document";
import type { PassportFields } from "@/lib/vault/passport-payload";
import { mergeAnswers, prefillFromMrz, prefillFromScanner } from "@/lib/visa-engine/mapping";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { evaluatePracticeAnswer } from "./evaluate";
import { buildPracticeCards, hasPracticeFacts } from "./questions";

type AdminClient = SupabaseClient<Database>;

type MemberRow = {
  group_id: string;
  traveler_id: string;
  role: "titular" | "acompanante";
  is_minor: boolean;
};

async function loadMembers(admin: AdminClient, groupId: string): Promise<MemberRow[]> {
  const { data } = await admin
    .from("group_members")
    .select("group_id, traveler_id, role, is_minor, guardian_traveler_id")
    .eq("group_id", groupId);
  return (data ?? []) as MemberRow[];
}

async function requireReadableTraveler(
  admin: AdminClient,
  userId: string,
  email: string | null,
  travelerId?: string | null,
) {
  const workspace = await resolveWorkspaceForUser(admin, userId, email, travelerId);
  const members = await loadMembers(admin, workspace.groupId);
  const requested = travelerId
    ? members.find((member) => member.traveler_id === travelerId)
    : members.find((member) => member.role === "titular") ?? members[0];
  if (!requested) return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  if (travelerId && !members.some((member) => member.traveler_id === travelerId)) {
    return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  }
  const traveler = await loadTravelerRecord(admin, requested.traveler_id);
  if (!canReadTravelerAnswers(requested, { travelerOwnerId: traveler?.owner_id ?? null, userId })) {
    return { ok: false as const, status: 403, error: "No puedes ver las respuestas de otro adulto" };
  }
  if (!traveler || traveler.owner_id !== userId) {
    return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  }
  let application = await ensureApplication(admin, requested.traveler_id, workspace.groupId);
  application = await ensureExpedienteStatus(admin, application);
  return { ok: true as const, workspace, member: requested, traveler, application };
}

async function loadAnswers(
  admin: AdminClient,
  userId: string,
  travelerId: string,
  application: { ds160_enc: string | null; answers_enc: string | null },
): Promise<Ds160Answers> {
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!traveler || traveler.owner_id !== userId) return {};
  const { dek } = await unwrapOwnedDek(admin, traveler);
  const stored = decryptDs160Answers(application.ds160_enc, dek);
  const scanner = decryptScannerAnswers(application.answers_enc, dek);
  const sensitive = await hasCurrentSensitiveConsent(admin, userId);
  let passport: Partial<PassportFields> | null = null;
  if (sensitive) {
    const { data } = await admin
      .from("vault_documents")
      .select("ciphertext")
      .eq("traveler_id", traveler.id)
      .eq("kind", "passport_fields")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data?.ciphertext) {
      try {
        passport = JSON.parse(await decryptVaultCiphertext(traveler, data.ciphertext)) as PassportFields;
      } catch {
        passport = null;
      }
    }
  }
  return mergeAnswers(prefillFromMrz(passport), prefillFromScanner(scanner), stored);
}

async function sessionCount(admin: AdminClient, applicationId: string): Promise<number> {
  const { data } = await admin
    .from("event_logs")
    .select("id, type")
    .eq("application_id", applicationId)
    .eq("type", "practice_session_done");
  return (data ?? []).length;
}

export async function loadPracticeSession(
  admin: AdminClient,
  userId: string,
  email: string | null,
  travelerId?: string | null,
) {
  const access = await requireReadableTraveler(admin, userId, email, travelerId);
  if (!access.ok) return access;

  const answers = await loadAnswers(admin, userId, access.member.traveler_id, access.application);
  const traveler = await loadTravelerRecord(admin, access.member.traveler_id);
  const scanner =
    traveler && traveler.owner_id === userId
      ? decryptScannerAnswers(access.application.answers_enc, (await unwrapOwnedDek(admin, traveler)).dek)
      : {};

  const count = await sessionCount(admin, access.application.id);
  if (!hasPracticeFacts(answers)) {
    return {
      ok: true as const,
      ready: false as const,
      reason: "dossier_not_started" as const,
      travelerId: access.member.traveler_id,
      cards: [],
      sessionCount: count,
    };
  }

  const built = await buildPracticeCards(answers, scanner);
  return {
    ok: true as const,
    ready: true as const,
    travelerId: access.member.traveler_id,
    cards: built.cards.map((card) => ({
      id: card.id,
      promptEs: card.promptEs,
      whyEs: card.whyEs,
      cueEs: card.cueEs,
    })),
    sessionCount: count,
    aiStatus: built.aiStatus,
  };
}

export async function evaluateTravelerPractice(
  admin: AdminClient,
  userId: string,
  email: string | null,
  input: { travelerId?: string | null; questionId: string; answer: string },
) {
  const access = await requireReadableTraveler(admin, userId, email, input.travelerId);
  if (!access.ok) return access;
  const answers = await loadAnswers(admin, userId, access.member.traveler_id, access.application);
  if (!hasPracticeFacts(answers)) {
    return { ok: false as const, status: 409, error: "dossier_not_started" };
  }
  const traveler = await loadTravelerRecord(admin, access.member.traveler_id);
  const scanner =
    traveler && traveler.owner_id === userId
      ? decryptScannerAnswers(access.application.answers_enc, (await unwrapOwnedDek(admin, traveler)).dek)
      : {};
  const evaluation = evaluatePracticeAnswer({
    questionId: input.questionId,
    answer: input.answer,
    answers,
    scanner,
  });
  return { ok: true as const, ...evaluation };
}

export async function completePracticeSession(
  admin: AdminClient,
  userId: string,
  email: string | null,
  input: { travelerId?: string | null; cardsCompleted: number; mode: "typed" | "silent" },
) {
  const access = await requireReadableTraveler(admin, userId, email, input.travelerId);
  if (!access.ok) return access;

  const payload = {
    cardsCompleted: input.cardsCompleted,
    mode: input.mode,
  };
  await admin.from("event_logs").insert({
    application_id: access.application.id,
    type: "practice_session_done",
    payload_min: payload as unknown as Json,
  });
  return {
    ok: true as const,
    recorded: true as const,
    sessionCount: await sessionCount(admin, access.application.id),
  };
}
