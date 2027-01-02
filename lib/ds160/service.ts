import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApplicationStatus, Database, Json } from "@/lib/db/types";
import { editHref } from "@/lib/ds160/spanish";
import { buildCeacPages, type CeacPagePayload } from "@/lib/ds160/ceac-pages";
import { captureHandledServerError } from "@/lib/observability/route-error";
import { pendingTexts, TRANSLATIONS_KEY, translateTexts, withTranslations } from "@/lib/ds160/translate";
import { maskApplicationId, maskSecret, type CeacMeta } from "@/lib/ds160/ceac-meta";
import { canReadTravelerAnswers, displayNameForMember, roleLabel } from "@/lib/expediente/access";
import { decryptDs160Answers, decryptJson, decryptScannerAnswers, encryptJson } from "@/lib/expediente/crypto-answers";
import { isCheckoutReadyStatus } from "@/lib/expediente/viajero";
import {
  ensureApplication,
  ensureExpedienteStatus,
  resolveWorkspaceForUser,
  loadTravelerRecord,
  transitionStatus,
  unwrapOwnedDek,
  type ApplicationRecord,
} from "@/lib/expediente/workspace";
import { hasCurrentSensitiveConsent } from "@/lib/vault/sensitive-consent";
import { decryptVaultCiphertext } from "@/lib/vault/decrypt-document";
import type { PassportFields } from "@/lib/vault/passport-payload";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { MINOR_TURNED_ADULT_MESSAGE, minorHasTurnedAdult } from "@/lib/expediente/adult-age";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { getMissingRequiredFields, mergeAnswers, prefillFromMrz, prefillFromScanner } from "@/lib/visa-engine/mapping";

type AdminClient = SupabaseClient<Database>;

export const PAID_APPLICATION_STATUSES = [
  "pagado",
  "firmado",
  "entrevista",
  "entrevista_agendada",
  "aprobada",
] as const;

type MemberRow = {
  group_id: string;
  traveler_id: string;
  role: "titular" | "acompanante";
  is_minor: boolean;
  guardian_traveler_id: string | null;
};

export type Ds160TravelerCard = {
  travelerId: string;
  role: string;
  roleLabel: string;
  isMinor: boolean;
  canReadAnswers: boolean;
  status: string;
  name: string;
  short: string;
  initials: string;
};

async function loadMembers(admin: AdminClient, groupId: string): Promise<MemberRow[]> {
  const { data } = await admin
    .from("group_members")
    .select("group_id, traveler_id, role, is_minor, guardian_traveler_id")
    .eq("group_id", groupId);
  return ((data ?? []) as MemberRow[]).sort((a, b) => {
    if (a.role === "titular") return -1;
    if (b.role === "titular") return 1;
    return 0;
  });
}

async function loadPassportFields(
  admin: AdminClient,
  traveler: Awaited<ReturnType<typeof loadTravelerRecord>>,
): Promise<Partial<PassportFields> | null> {
  if (!traveler) return null;
  const { data } = await admin
    .from("vault_documents")
    .select("ciphertext")
    .eq("traveler_id", traveler.id)
    .eq("kind", "passport_fields")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.ciphertext) return null;
  try {
    return JSON.parse(await decryptVaultCiphertext(traveler, data.ciphertext)) as PassportFields;
  } catch {
    return null;
  }
}

export async function groupHasPaidDs160Order(admin: AdminClient, groupId: string): Promise<boolean> {
  const { data } = await admin
    .from("orders")
    .select("id, status, kind")
    .eq("group_id", groupId)
    .eq("kind", "ds160");
  return (data ?? []).some((order) => order.status === "pagado");
}

export function isPaidApplicationStatus(status: string): boolean {
  return (PAID_APPLICATION_STATUSES as readonly string[]).includes(status);
}

export async function isCopilotUnlocked(
  admin: AdminClient,
  groupId: string,
  status: string,
): Promise<boolean> {
  if (isPaidApplicationStatus(status)) return true;
  return groupHasPaidDs160Order(admin, groupId);
}

async function loadAnswers(
  admin: AdminClient,
  userId: string,
  travelerId: string,
  application: ApplicationRecord,
): Promise<Ds160Answers> {
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!traveler || traveler.owner_id !== userId) return {};
  return loadTravelerAnswersForReadiness(admin, travelerId, application, userId);
}

async function loadTravelerAnswersForReadiness(
  admin: AdminClient,
  travelerId: string,
  application: ApplicationRecord,
  consentUserId?: string,
): Promise<Ds160Answers> {
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!traveler) return {};
  const { dek } = await unwrapOwnedDek(admin, traveler);
  const stored = decryptDs160Answers(application.ds160_enc, dek);
  const scanner = decryptScannerAnswers(application.answers_enc, dek);
  const consentOwner = consentUserId ?? traveler.owner_id;
  const sensitive = await hasCurrentSensitiveConsent(admin, consentOwner);
  const passport = sensitive ? await loadPassportFields(admin, traveler) : null;
  return mergeAnswers(prefillFromMrz(passport), prefillFromScanner(scanner), stored);
}

async function openRedFlagCount(admin: AdminClient, applicationId: string): Promise<number> {
  const { data } = await admin
    .from("coherence_flags")
    .select("id, severity, resolved_at")
    .eq("application_id", applicationId);
  return (data ?? []).filter((row) => row.severity === "roja" && !row.resolved_at).length;
}

async function recordEvent(
  admin: AdminClient,
  applicationId: string | null,
  type: string,
  payload: Record<string, unknown>,
) {
  await admin.from("event_logs").insert({
    application_id: applicationId,
    type,
    payload_min: payload as Json,
  });
}

function progressRecord(progress: Json): Record<string, unknown> {
  if (progress && typeof progress === "object" && !Array.isArray(progress)) {
    return { ...(progress as Record<string, unknown>) };
  }
  return {};
}

export async function hasFinalPdfGenerated(
  admin: AdminClient,
  application: ApplicationRecord,
): Promise<boolean> {
  const progress = progressRecord(application.ds160_progress);
  if (typeof progress.ds160_final_generated_at === "string" && progress.ds160_final_generated_at) {
    return true;
  }
  const { data } = await admin
    .from("event_logs")
    .select("id, type")
    .eq("application_id", application.id)
    .eq("type", "ds160_final_generated")
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

async function requireReadableTraveler(admin: AdminClient, userId: string, travelerId: string) {
  const workspace = await resolveWorkspaceForUser(admin, userId, null, travelerId);
  const members = await loadMembers(admin, workspace.groupId);
  const member = members.find((item) => item.traveler_id === travelerId);
  if (!member) return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!canReadTravelerAnswers(member, { travelerOwnerId: traveler?.owner_id ?? null, userId })) {
    return { ok: false as const, status: 403, error: "No puedes ver las respuestas de otro adulto" };
  }
  if (!traveler || traveler.owner_id !== userId) {
    return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  }
  let application = await ensureApplication(admin, travelerId, workspace.groupId);
  application = await ensureExpedienteStatus(admin, application);
  return { ok: true as const, workspace, member, traveler, application, members };
}

async function travelerCards(
  admin: AdminClient,
  userId: string,
  members: MemberRow[],
  groupId: string,
): Promise<Ds160TravelerCard[]> {
  const cards: Ds160TravelerCard[] = [];
  for (const member of members) {
    let application = await ensureApplication(admin, member.traveler_id, groupId);
    application = await ensureExpedienteStatus(admin, application);
    const traveler = await loadTravelerRecord(admin, member.traveler_id);
    const readable = canReadTravelerAnswers(member, { travelerOwnerId: traveler?.owner_id ?? null, userId });
    const answers = readable ? await loadAnswers(admin, userId, member.traveler_id, application) : {};
    const names = displayNameForMember({
      role: member.role,
      isMinor: member.is_minor,
      givenNames: typeof answers.givenNames === "string" ? answers.givenNames : null,
      surnames: typeof answers.surnames === "string" ? answers.surnames : null,
      canReadAnswers: readable,
    });
    cards.push({
      travelerId: member.traveler_id,
      role: member.role,
      roleLabel: roleLabel(member.role, member.is_minor),
      isMinor: member.is_minor,
      canReadAnswers: readable,
      status: application.status,
      ...names,
    });
  }
  return cards;
}

export async function loadDs160Copilot(
  admin: AdminClient,
  userId: string,
  email: string | null,
  requestedTravelerId?: string | null,
) {
  const workspace = await resolveWorkspaceForUser(admin, userId, email, requestedTravelerId);
  const members = await loadMembers(admin, workspace.groupId);
  if (requestedTravelerId) {
    const requested = members.find((member) => member.traveler_id === requestedTravelerId);
    if (!requested) {
      return { error: "Viajero no encontrado", statusCode: 404 as const };
    }
    const requestedTraveler = await loadTravelerRecord(admin, requested.traveler_id);
    if (!canReadTravelerAnswers(requested, { travelerOwnerId: requestedTraveler?.owner_id ?? null, userId })) {
      return { error: "No puedes ver las respuestas de otro adulto", statusCode: 403 as const };
    }
  }
  const travelers = await travelerCards(admin, userId, members, workspace.groupId);
  const readableTravelers = travelers.filter((traveler) => traveler.canReadAnswers);
  const active =
    readableTravelers.find((traveler) => traveler.travelerId === requestedTravelerId) ??
    readableTravelers.find((traveler) => traveler.role === "titular") ??
    readableTravelers[0] ??
    null;

  if (!active) {
    return {
      unlocked: false as const,
      reason: "payment_required" as const,
      status: "expediente",
      travelers,
      activeTravelerId: null,
    };
  }

  const member = members.find((item) => item.traveler_id === active.travelerId);
  const activeTraveler = member ? await loadTravelerRecord(admin, member.traveler_id) : null;
  if (!member || !canReadTravelerAnswers(member, { travelerOwnerId: activeTraveler?.owner_id ?? null, userId })) {
    return {
      unlocked: false as const,
      reason: "payment_required" as const,
      status: active.status,
      travelers,
      activeTravelerId: active.travelerId,
    };
  }

  let application = await ensureApplication(admin, active.travelerId, workspace.groupId);
  application = await ensureExpedienteStatus(admin, application);
  const unlocked = await isCopilotUnlocked(admin, workspace.groupId, application.status);
  if (!unlocked) {
    return {
      unlocked: false as const,
      reason: "payment_required" as const,
      status: application.status,
      travelers,
      activeTravelerId: active.travelerId,
    };
  }

  const traveler = await loadTravelerRecord(admin, active.travelerId);
  if (!traveler) {
    return {
      unlocked: false as const,
      reason: "payment_required" as const,
      status: application.status,
      travelers,
      activeTravelerId: active.travelerId,
    };
  }

  const { dek } = await unwrapOwnedDek(admin, traveler);
  const answers = await loadAnswers(admin, userId, active.travelerId, application);
  const pages: CeacPagePayload[] = buildCeacPages(answers);
  const meta = decryptJson<CeacMeta>(application.ceac_app_id_enc, dek);
  const redFlags = await openRedFlagCount(admin, application.id);
  const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers);
  const signed = application.status === "firmado" || isPaidApplicationStatus(application.status) && application.status !== "pagado";

  return {
    unlocked: true as const,
    status: application.status,
    travelers,
    activeTravelerId: active.travelerId,
    pages,
    openRedFlags: redFlags,
    missingRequired: missing.length,
    missingHref: missing[0] ? (editHref(missing[0].id) ?? "/expediente/revision") : null,
    signed: application.status === "firmado" || signed,
    canSign: redFlags === 0 && missing.length === 0 && application.status === "pagado",
    pdfGenerated: await hasFinalPdfGenerated(admin, application),
    ceacMeta: meta
      ? {
          applicationId: meta.applicationId.toUpperCase(),
          securityQuestion: meta.securityQuestion,
          securityAnswer: meta.securityAnswer,
        }
      : null,
  };
}

export async function saveCeacMeta(
  admin: AdminClient,
  userId: string,
  travelerId: string,
  meta: CeacMeta,
) {
  const access = await requireReadableTraveler(admin, userId, travelerId);
  if (!access.ok) return access;
  const unlocked = await isCopilotUnlocked(admin, access.workspace.groupId, access.application.status);
  if (!unlocked) {
    return { ok: false as const, status: 409, error: "payment_required" };
  }

  const { dek, traveler } = await unwrapOwnedDek(admin, access.traveler);
  const cipher = encryptJson(
    {
      applicationId: meta.applicationId.toUpperCase(),
      securityQuestion: meta.securityQuestion,
      securityAnswer: meta.securityAnswer,
    },
    dek,
    traveler.dek_version,
  );

  const { error } = await admin
    .from("applications")
    .update({
      ceac_app_id_enc: cipher,
      last_activity_at: new Date().toISOString(),
    })
    .eq("id", access.application.id);
  if (error) return { ok: false as const, status: 500, error: "No se pudo guardar" };

  await recordEvent(admin, access.application.id, "ceac_meta_saved", {
    saved: true,
  });

  return {
    ok: true as const,
    applicationIdMasked: maskApplicationId(meta.applicationId),
    securityQuestion: meta.securityQuestion,
    securityAnswerMasked: maskSecret(meta.securityAnswer),
  };
}

/** Translates the free texts the traveler asked for. What fails stays pending and can be tried again. */
export async function translateDs160Texts(admin: AdminClient, userId: string, travelerId: string) {
  const access = await requireReadableTraveler(admin, userId, travelerId);
  if (!access.ok) return access;
  if (!(await isCopilotUnlocked(admin, access.workspace.groupId, access.application.status))) {
    return { ok: false as const, status: 409, error: "payment_required" };
  }
  const source = pendingTexts(US_B1B2_DS160_SCHEMA, await loadAnswers(admin, userId, travelerId, access.application));
  const { english, problem } = await translateTexts(source);
  const pending = Object.keys(source).filter((id) => !english[id]).length;
  if (problem) {
    await captureHandledServerError(new Error(`DS-160 translation incomplete: ${problem}`), { route: "ds160/travelerId/translate", pending });
  }
  if (Object.keys(english).length === 0) return { ok: true as const, pending, problem };

  // The answers may have changed while the texts were away.
  const { data: fresh } = await admin.from("applications").select("ds160_enc").eq("id", access.application.id).maybeSingle();
  const { dek, traveler } = await unwrapOwnedDek(admin, access.traveler);
  const stored = decryptDs160Answers(fresh?.ds160_enc ?? access.application.ds160_enc, dek);
  const next = { ...stored, [TRANSLATIONS_KEY]: withTranslations(stored, source, english) };
  const { error } = await admin
    .from("applications")
    .update({ ds160_enc: encryptJson(next, dek, traveler.dek_version), last_activity_at: new Date().toISOString() })
    .eq("id", access.application.id);
  if (error) return { ok: false as const, status: 500, error: "No se pudo guardar" };
  return { ok: true as const, pending, problem };
}

export async function signDs160Application(admin: AdminClient, userId: string, travelerId: string) {
  const access = await requireReadableTraveler(admin, userId, travelerId);
  if (!access.ok) return access;

  const unlocked = await isCopilotUnlocked(admin, access.workspace.groupId, access.application.status);
  if (!unlocked) {
    return { ok: false as const, status: 409, error: "payment_required", reason: "payment_required" };
  }

  const answers = await loadAnswers(admin, userId, travelerId, access.application);
  const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers);
  const redFlags = await openRedFlagCount(admin, access.application.id);
  if (redFlags > 0 || missing.length > 0) {
    return {
      ok: false as const,
      status: 409,
      error: "sign_blocked",
      openRedFlags: redFlags,
      missingRequired: missing.length,
    };
  }

  if (access.application.status === "firmado") {
    return { ok: true as const, status: "firmado" as ApplicationStatus };
  }

  if (access.application.status !== "pagado") {
    return { ok: false as const, status: 409, error: "sign_blocked", reason: "status_not_paid" };
  }

  const transitioned = await transitionStatus(admin, access.application.id, "pagado", "firmado");
  if (!transitioned) {
    return { ok: false as const, status: 409, error: "sign_blocked", reason: "transition_failed" };
  }

  await recordEvent(admin, access.application.id, "ds160_signed", {
    traveler_id: travelerId,
    from: "pagado",
    to: "firmado",
  });

  return { ok: true as const, status: "firmado" as ApplicationStatus };
}

export async function generateDs160Pdf(admin: AdminClient, userId: string, travelerId: string) {
  const access = await requireReadableTraveler(admin, userId, travelerId);
  if (!access.ok) return access;
  const unlocked = await isCopilotUnlocked(admin, access.workspace.groupId, access.application.status);
  if (!unlocked) {
    return { ok: false as const, status: 409, error: "payment_required" };
  }
  const { data: openOrders } = await admin
    .from("orders")
    .select("id, status, kind")
    .eq("group_id", access.workspace.groupId)
    .eq("kind", "ds160");
  if ((openOrders ?? []).some((order) => order.status === "revision")) {
    return { ok: false as const, status: 409, error: "withdrawal_in_review" };
  }

  const answers = await loadAnswers(admin, userId, travelerId, access.application);
  if (access.member.is_minor && minorHasTurnedAdult(String(answers.birthDate ?? ""))) {
    return { ok: false as const, status: 409, error: MINOR_TURNED_ADULT_MESSAGE };
  }
  const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers);
  const redFlags = await openRedFlagCount(admin, access.application.id);
  if (missing.length > 0 || redFlags > 0) {
    return { ok: false as const, status: 409, error: "dossier_not_ready" };
  }
  const pages = buildCeacPages(answers);
  return { ok: true as const, pages, application: access.application, travelerId };
}

export async function recordDs160FinalGenerated(
  admin: AdminClient,
  application: ApplicationRecord,
  travelerId: string,
) {
  const generatedAt = new Date().toISOString();
  const progress = progressRecord(application.ds160_progress);
  progress.ds160_final_generated_at = generatedAt;

  await admin
    .from("applications")
    .update({
      ds160_progress: progress as Json,
      last_activity_at: generatedAt,
    })
    .eq("id", application.id);

  await recordEvent(admin, application.id, "ds160_final_generated", {
    traveler_id: travelerId,
    generated_at: generatedAt,
  });

  return generatedAt;
}

export async function listPendingCheckoutTravelers(admin: AdminClient, groupId: string, _userId?: string) {
  const members = await loadMembers(admin, groupId);
  const pending: Array<{ travelerId: string; status: string }> = [];
  for (const member of members) {
    let application = await ensureApplication(admin, member.traveler_id, groupId);
    application = await ensureExpedienteStatus(admin, application);
    if (!isCheckoutReadyStatus(application.status) && !isPaidApplicationStatus(application.status)) {
      pending.push({ travelerId: member.traveler_id, status: application.status });
      continue;
    }
    if (application.status === "ds160_listo" || isPaidApplicationStatus(application.status)) {
      const answers = await loadTravelerAnswersForReadiness(admin, member.traveler_id, application);
      const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers);
      const redFlags = await openRedFlagCount(admin, application.id);
      const turnedAdult = member.is_minor && minorHasTurnedAdult(String(answers.birthDate ?? ""));
      if (missing.length > 0 || redFlags > 0 || turnedAdult) {
        pending.push({
          travelerId: member.traveler_id,
          status: turnedAdult ? "minor_turned_adult" : application.status,
        });
      }
    }
  }
  return pending;
}
