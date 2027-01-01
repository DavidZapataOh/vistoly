import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { quoteFromPeopleCount } from "@/lib/payments/pricing";
import { decryptVaultCiphertext } from "@/lib/vault/decrypt-document";
import { generateDek } from "@/lib/vault/crypto";
import { activeProvider } from "@/lib/vault/keys";
import { MINOR_REPRESENTATION_TEXT_VERSION } from "@/lib/vault/consent";
import { hasCurrentSensitiveConsent, hasMinorRepresentationConsent } from "@/lib/vault/sensitive-consent";
import type { PassportFields } from "@/lib/vault/passport-payload";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import {
  computeChapterProgress,
  getMissingRequiredFields,
  mergeAnswers,
  prefillFromMrz,
  prefillFromScanner,
} from "@/lib/visa-engine/mapping";
import { evaluateDs160Coherence, type CoherenceRuleFlag } from "@/lib/visa-engine/coherence-ds160";
import { reviewDs160WithAi } from "@/lib/visa-engine/ai-review/review";
import type { ValidatedAiFlag } from "@/lib/visa-engine/ai-review/validate";
import { canReadTravelerAnswers, displayNameForMember, roleLabel } from "./access";
import { isCheckoutReadyStatus } from "./viajero";
import { TRANSLATIONS_KEY } from "@/lib/ds160/translate";
import { decryptDs160Answers, decryptScannerAnswers, encryptJson } from "./crypto-answers";
import { copyForRule, type FlagCopy } from "./flag-copy";
import {
  ensureApplication,
  ensureExpedienteStatus,
  ensureOwnerWorkspace,
  loadTravelerRecord,
  newTravelerId,
  resolveWorkspaceForUser,
  reopenUnpaidDs160,
  transitionStatus,
  unwrapOwnedDek,
  type ApplicationRecord,
} from "./workspace";
import { loadGroupMemberProgress, MAX_GROUP_MEMBERS, publicInvite } from "@/lib/groups/invites";
import { PAID_GROUP_MEMBERSHIP_LOCKED, paidGroupMembershipLocked } from "@/lib/payments/group-lock";
import { supersedePendingPaymentLinks } from "@/lib/payments/supersede-link";

type AdminClient = SupabaseClient<Database>;

export type PublicFlag = {
  id: string;
  ruleId: string | null;
  source: "regla" | "ia";
  severity: "roja" | "ambar";
  axis: string;
  citation: string | null;
  titleEs: string;
  detailEs: string;
  chapter: string;
  /** The question to open, when the flag is about one. */
  fieldId?: string;
};

type MemberRow = {
  group_id: string;
  traveler_id: string;
  role: "titular" | "acompanante";
  is_minor: boolean;
  guardian_traveler_id: string | null;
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

async function persistRuleFlags(
  admin: AdminClient,
  applicationId: string,
  flags: CoherenceRuleFlag[],
) {
  const { data: existing } = await admin
    .from("coherence_flags")
    .select("id, source, resolved_at")
    .eq("application_id", applicationId);
  for (const row of existing ?? []) {
    if (row.source === "regla" && !row.resolved_at) {
      await admin.from("coherence_flags").delete().eq("id", row.id);
    }
  }
  for (const flag of flags) {
    await admin.from("coherence_flags").insert({
      application_id: applicationId,
      rule_id: flag.ruleId,
      source: "regla",
      severity: flag.severity,
      axis: flag.axis,
      citation: flag.citation,
    });
  }
}

async function persistAiFlags(admin: AdminClient, applicationId: string, flags: ValidatedAiFlag[]) {
  const { data: existing } = await admin
    .from("coherence_flags")
    .select("id, source, resolved_at")
    .eq("application_id", applicationId);
  for (const row of existing ?? []) {
    if (row.source === "ia" && !row.resolved_at) {
      await admin.from("coherence_flags").delete().eq("id", row.id);
    }
  }
  for (const flag of flags) {
    await admin.from("coherence_flags").insert({
      application_id: applicationId,
      rule_id: flag.ruleId,
      source: "ia",
      severity: flag.severity,
      axis: flag.axis,
      citation: flag.citation,
    });
  }
}

async function loadOpenFlags(admin: AdminClient, applicationId: string): Promise<PublicFlag[]> {
  const { data } = await admin
    .from("coherence_flags")
    .select("id, rule_id, source, severity, axis, citation, resolved_at")
    .eq("application_id", applicationId);
  return (data ?? [])
    .filter((row) => !row.resolved_at)
    .map((row) => {
      const copy: FlagCopy =
        row.source === "ia"
          ? {
              titleEs: "Punto de coherencia",
              detailEs: "Hay una contradicción que conviene aclarar antes de continuar.",
              chapter: "plan-viaje",
            }
          : copyForRule(row.rule_id);
      return {
        id: row.id,
        ruleId: row.rule_id,
        source: row.source,
        severity: row.severity,
        axis: row.axis,
        citation: row.citation,
        titleEs: copy.titleEs,
        detailEs: copy.detailEs,
        chapter: copy.chapter,
        fieldId: copy.fieldId,
      };
    });
}

async function answersForTraveler(
  admin: AdminClient,
  userId: string,
  travelerId: string,
  application: ApplicationRecord,
  member: MemberRow,
): Promise<{
  answers: Ds160Answers | null;
  scanner: ReturnType<typeof decryptScannerAnswers> | null;
  prefills: { mrz: Ds160Answers; scanner: Ds160Answers };
  dekVersion: number;
}> {
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!traveler || traveler.owner_id !== userId) {
    return { answers: null, scanner: null, prefills: { mrz: {}, scanner: {} }, dekVersion: 1 };
  }
  const readable = canReadTravelerAnswers(member, { travelerOwnerId: traveler.owner_id, userId });
  const { dek } = await unwrapOwnedDek(admin, traveler);
  const stored = decryptDs160Answers(application.ds160_enc, dek);
  const scanner = decryptScannerAnswers(application.answers_enc, dek);
  const sensitive = await hasCurrentSensitiveConsent(admin, userId);
  const passport = sensitive ? await loadPassportFields(admin, traveler) : null;
  const mrz = prefillFromMrz(passport);
  const scannerPrefill = prefillFromScanner(scanner);
  const answers = readable ? mergeAnswers(mrz, scannerPrefill, stored) : null;
  // Only the copy guide uses the English versions; the editor would send them back with every save.
  if (answers) delete answers[TRANSLATIONS_KEY];
  return {
    answers,
    scanner: readable ? scanner : null,
    prefills: { mrz, scanner: scannerPrefill },
    dekVersion: traveler.dek_version,
  };
}

export async function loadExpedienteHub(
  admin: AdminClient,
  userId: string,
  email: string | null,
  requestedTravelerId?: string | null,
) {
  const workspace = await resolveWorkspaceForUser(admin, userId, email, requestedTravelerId);
  const members = await loadMembers(admin, workspace.groupId);
  const people = [];

  for (const member of members) {
    let application = await ensureApplication(admin, member.traveler_id, workspace.groupId);
    application = await ensureExpedienteStatus(admin, application);
    const traveler = await loadTravelerRecord(admin, member.traveler_id);
    const readable = canReadTravelerAnswers(member, {
      travelerOwnerId: traveler?.owner_id ?? null,
      userId,
    });
    const loaded = readable
      ? await answersForTraveler(admin, userId, member.traveler_id, application, member)
      : { answers: null, scanner: null, prefills: { mrz: {}, scanner: {} }, dekVersion: 1 };
    const progress = readable
      ? computeChapterProgress(US_B1B2_DS160_SCHEMA, loaded.answers ?? {})
      : {
          chapters_done: Number((application.ds160_progress as { chapters_done?: number } | null)?.chapters_done ?? 0),
          chapters_total: Number((application.ds160_progress as { chapters_total?: number } | null)?.chapters_total ?? 10),
          chapters: {},
        };
    const names = displayNameForMember({
      role: member.role,
      isMinor: member.is_minor,
      givenNames: typeof loaded.answers?.givenNames === "string" ? loaded.answers.givenNames : null,
      surnames: typeof loaded.answers?.surnames === "string" ? loaded.answers.surnames : null,
      canReadAnswers: readable,
    });
    people.push({
      travelerId: member.traveler_id,
      role: member.role,
      roleLabel: roleLabel(member.role, member.is_minor),
      isMinor: member.is_minor,
      canReadAnswers: readable,
      status: application.status,
      progress,
      flags: readable ? await loadOpenFlags(admin, application.id) : [],
      answers: loaded.answers,
      prefills: readable ? loaded.prefills : { mrz: {}, scanner: {} },
      ...names,
    });
  }

  const active =
    people.find((person) => person.travelerId === requestedTravelerId) ??
    people.find((person) => person.role === "titular") ??
    people[0] ??
    null;

  const quote = quoteFromPeopleCount({
    groupId: workspace.groupId,
    people: Math.max(1, people.length),
  });

  const missingRequired =
    active?.canReadAnswers && active.answers
      ? getMissingRequiredFields(US_B1B2_DS160_SCHEMA, active.answers)
      : [{ id: "unreadable", chapter: "pasaporte-personal" as const, labelEs: "" }];
  const openRedFlags = (active?.flags ?? []).filter((flag) => flag.severity === "roja");
  const readyForCheckout = Boolean(
    active?.canReadAnswers &&
      missingRequired.length === 0 &&
      openRedFlags.length === 0 &&
      isCheckoutReadyStatus(active.status),
  );

  return {
    groupId: workspace.groupId,
    travelers: people.map((person) => ({
      travelerId: person.travelerId,
      role: person.role,
      roleLabel: person.roleLabel,
      isMinor: person.isMinor,
      canReadAnswers: person.canReadAnswers,
      status: person.status,
      progress: {
        chapters_done: person.progress.chapters_done,
        chapters_total: person.progress.chapters_total,
      },
      name: person.name,
      short: person.short,
      initials: person.initials,
    })),
    activeTravelerId: active?.travelerId ?? null,
    accountEmail: active?.role === "titular" ? email : null,
    active: active
      ? {
          travelerId: active.travelerId,
          status: active.status,
          canReadAnswers: active.canReadAnswers,
          answers: active.answers,
          prefills: active.prefills,
          progress: active.progress,
          flags: active.flags,
          readyForCheckout,
        }
      : null,
    readyForCheckout,
    schema: {
      version: US_B1B2_DS160_SCHEMA.version,
      chapters: US_B1B2_DS160_SCHEMA.chapters,
    },
    pricing: {
      people: quote.people,
      firstPersonCop: quote.firstPersonCop,
      extraPeopleCop: quote.extraPeopleCop,
      serviceTotalCop: quote.serviceTotalCop,
      consularFeeUsd: quote.consularFeeUsd,
      consularFeeLabel: `USD 185 × ${quote.people}`,
    },
  };
}

async function requireWritableTraveler(
  admin: AdminClient,
  userId: string,
  travelerId: string,
) {
  const workspace = await resolveWorkspaceForUser(admin, userId, null, travelerId);
  const members = await loadMembers(admin, workspace.groupId);
  const member = members.find((item) => item.traveler_id === travelerId);
  if (!member) return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  const traveler = await loadTravelerRecord(admin, travelerId);
  if (!canReadTravelerAnswers(member, { travelerOwnerId: traveler?.owner_id ?? null, userId })) {
    return { ok: false as const, status: 403, error: "No puedes ver ni editar las respuestas de otro adulto" };
  }
  if (!traveler || traveler.owner_id !== userId) {
    return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  }
  let application = await ensureApplication(admin, travelerId, workspace.groupId);
  application = await ensureExpedienteStatus(admin, application);
  return { ok: true as const, workspace, member, traveler, application, members };
}

/** Two saves at once read the same dossier, so the second one starts over instead of erasing the first. */
const SAVE_ATTEMPTS = 4;

export async function saveTravelerAnswers(
  admin: AdminClient,
  userId: string,
  travelerId: string,
  incoming: Ds160Answers,
  attempt = 1,
): Promise<
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      progress: ReturnType<typeof computeChapterProgress>;
      flags: Awaited<ReturnType<typeof loadOpenFlags>>;
      missing: ReturnType<typeof getMissingRequiredFields>;
      status: ApplicationRecord["status"];
    }
> {
  const access = await requireWritableTraveler(admin, userId, travelerId);
  if (!access.ok) return access;

  const { dek, traveler } = await unwrapOwnedDek(admin, access.traveler);
  const current = decryptDs160Answers(access.application.ds160_enc, dek);
  const merged = mergeAnswers(current, incoming);
  // The English versions are written by the translation alone.
  if (current[TRANSLATIONS_KEY] === undefined) delete merged[TRANSLATIONS_KEY];
  else merged[TRANSLATIONS_KEY] = current[TRANSLATIONS_KEY];
  const progress = computeChapterProgress(US_B1B2_DS160_SCHEMA, merged);
  const cipher = encryptJson(merged, dek, traveler.dek_version);

  const readAt = access.application.last_activity_at;
  // Always later than the one read, or two saves in the same millisecond would look alike.
  const savedAt = new Date(Math.max(Date.now(), (Date.parse(readAt ?? "") || 0) + 1)).toISOString();
  const update = admin
    .from("applications")
    .update({
      ds160_enc: cipher,
      ds160_progress: progress as unknown as Json,
      last_activity_at: savedAt,
    })
    .eq("id", access.application.id);
  const { data: written, error } = await (readAt ? update.eq("last_activity_at", readAt) : update.is("last_activity_at", null)).select("id");
  if (error) return { ok: false as const, status: 500, error: "No se pudo guardar" };
  if (!written?.length) {
    if (attempt >= SAVE_ATTEMPTS) return { ok: false as const, status: 409, error: "No se pudo guardar" };
    return saveTravelerAnswers(admin, userId, travelerId, incoming, attempt + 1);
  }

  const scanner = decryptScannerAnswers(access.application.answers_enc, dek);
  const sensitive = await hasCurrentSensitiveConsent(admin, userId);
  const passport = sensitive ? await loadPassportFields(admin, access.traveler) : null;
  const answers = mergeAnswers(prefillFromMrz(passport), prefillFromScanner(scanner), merged);
  const flags = evaluateDs160Coherence({
    ds160: answers,
    scanner,
    group: { memberCount: access.members.length, companionNames: [] },
  });
  await persistRuleFlags(admin, access.application.id, flags);

  const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers);
  const openFlags = await loadOpenFlags(admin, access.application.id);
  const openRed = openFlags.filter((flag) => flag.severity === "roja");
  let status = access.application.status;
  if (status === "ds160_listo" && (missing.length > 0 || openRed.length > 0)) {
    const reopened = await reopenUnpaidDs160(admin, access.application.id);
    if (reopened) status = reopened.status;
  }

  return {
    ok: true as const,
    progress,
    flags: openFlags,
    missing,
    status,
  };
}

export async function reviewTravelerExpediente(
  admin: AdminClient,
  userId: string,
  travelerId: string,
) {
  const access = await requireWritableTraveler(admin, userId, travelerId);
  if (!access.ok) return access;

  const { dek } = await unwrapOwnedDek(admin, access.traveler);
  const stored = decryptDs160Answers(access.application.ds160_enc, dek);
  const scanner = decryptScannerAnswers(access.application.answers_enc, dek);
  const sensitive = await hasCurrentSensitiveConsent(admin, userId);
  const passport = sensitive ? await loadPassportFields(admin, access.traveler) : null;
  const answers = mergeAnswers(prefillFromMrz(passport), prefillFromScanner(scanner), stored);
  const missing = getMissingRequiredFields(US_B1B2_DS160_SCHEMA, answers);
  const ruleFlags = evaluateDs160Coherence({
    ds160: answers,
    scanner,
    group: { memberCount: access.members.length, companionNames: [] },
  });
  await persistRuleFlags(admin, access.application.id, ruleFlags);

  const axisBefore = access.application.axis_words;
  const ai = await reviewDs160WithAi({ ds160: answers, scanner });
  await persistAiFlags(admin, access.application.id, ai.flags);

  const openFlags = await loadOpenFlags(admin, access.application.id);
  const openRed = openFlags.filter((flag) => flag.severity === "roja");
  let status = access.application.status;
  let unlocked = false;

  if (missing.length === 0 && openRed.length === 0 && status === "expediente") {
    const transitioned = await transitionStatus(admin, access.application.id, "expediente", "ds160_listo");
    if (transitioned) {
      status = "ds160_listo";
      unlocked = true;
    }
  } else if (status === "ds160_listo" && missing.length === 0 && openRed.length === 0) {
    unlocked = true;
  } else if (status === "ds160_listo") {
    const reopened = await reopenUnpaidDs160(admin, access.application.id);
    if (reopened) status = reopened.status;
  }

  return {
    ok: true as const,
    status,
    unlocked,
    aiStatus: ai.aiStatus,
    missing,
    flags: openFlags,
    blockers: {
      missing,
      flags: openRed,
    },
    axisWords: axisBefore,
  };
}

export async function loadGroupState(admin: AdminClient, userId: string, email: string | null) {
  const workspace = await resolveWorkspaceForUser(admin, userId, email);
  const members = await loadMembers(admin, workspace.groupId);
  const travelerIds = members.map((member) => member.traveler_id);

  const [{ data: applications }, { data: travelers }, { data: inviteRows }, progress] = await Promise.all([
    travelerIds.length
      ? admin
          .from("applications")
          .select("id, traveler_id, status, ds160_enc, ds160_progress, created_at")
          .eq("group_id", workspace.groupId)
          .in("traveler_id", travelerIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as Array<{
          id: string;
          traveler_id: string;
          status: ApplicationRecord["status"];
          ds160_enc: string | null;
          ds160_progress: Json;
          created_at: string;
        }> }),
    travelerIds.length
      ? admin
          .from("travelers")
          .select("id, owner_id, dek_wrapped, dek_provider, dek_version, keep_vault, deleted_at")
          .in("id", travelerIds)
      : Promise.resolve({ data: [] as Array<{
          id: string;
          owner_id: string;
          dek_wrapped: string | null;
          dek_provider: "env" | "kms";
          dek_version: number;
          keep_vault: boolean;
          deleted_at: string | null;
        }> }),
    admin
      .from("group_invites")
      .select(
        "id, group_id, invited_by, token_hash, role, invited_label, accepted_by, accepted_traveler_id, expires_at, revoked_at, created_at",
      )
      .eq("group_id", workspace.groupId)
      .order("created_at", { ascending: false }),
    loadGroupMemberProgress(admin, workspace.groupId),
  ]);

  const latestByTraveler = new Map<
    string,
    {
      id: string;
      traveler_id: string;
      status: ApplicationRecord["status"];
      ds160_enc: string | null;
      ds160_progress: Json;
    }
  >();
  for (const application of applications ?? []) {
    if (!latestByTraveler.has(application.traveler_id)) latestByTraveler.set(application.traveler_id, application);
  }
  const travelerById = new Map((travelers ?? []).map((row) => [row.id, row]));
  const progressByTraveler = new Map(progress.map((row) => [row.travelerId, row]));

  const people = await Promise.all(
    members.map(async (member) => {
      let application = latestByTraveler.get(member.traveler_id) ?? null;
      if (!application) {
        const created = await ensureApplication(admin, member.traveler_id, workspace.groupId);
        application = created;
      }
      const traveler = travelerById.get(member.traveler_id) ?? null;
      const readable = canReadTravelerAnswers(member, {
        travelerOwnerId: traveler?.owner_id ?? null,
        userId,
      });
      let givenNames: string | null = null;
      let surnames: string | null = null;
      if (readable && traveler && !traveler.deleted_at && application.ds160_enc) {
        try {
          const { dek } = await unwrapOwnedDek(admin, traveler);
          const answers = decryptDs160Answers(application.ds160_enc, dek);
          givenNames = typeof answers.givenNames === "string" ? answers.givenNames : null;
          surnames = typeof answers.surnames === "string" ? answers.surnames : null;
        } catch {
          givenNames = null;
          surnames = null;
        }
      }
      const isolated = progressByTraveler.get(member.traveler_id);
      const chaptersDone = Number((application.ds160_progress as { chapters_done?: number } | null)?.chapters_done ?? 0);
      const chaptersTotal = Number((application.ds160_progress as { chapters_total?: number } | null)?.chapters_total ?? 10);
      const names = displayNameForMember({
        role: member.role,
        isMinor: member.is_minor,
        givenNames,
        surnames,
        canReadAnswers: readable,
      });
      return {
        travelerId: member.traveler_id,
        role: member.role,
        roleLabel: roleLabel(member.role, member.is_minor),
        isMinor: member.is_minor,
        canReadAnswers: readable,
        status: application.status,
        progress: { chapters_done: chaptersDone, chapters_total: chaptersTotal },
        name: readable ? names.name : isolated?.displayName ?? names.name,
        short: names.short,
        initials: names.initials,
        completionPercent:
          isolated?.completionPercent ?? Math.round((chaptersDone / Math.max(chaptersTotal, 1)) * 100),
        applicationStatus: isolated?.applicationStatus ?? application.status,
      };
    }),
  );

  const quote = quoteFromPeopleCount({
    groupId: workspace.groupId,
    people: Math.max(1, people.length),
  });

  return {
    groupId: workspace.groupId,
    members: people.map((member) => ({
      travelerId: member.travelerId,
      role: member.role,
      roleLabel: member.roleLabel,
      isMinor: member.isMinor,
      canReadAnswers: member.canReadAnswers,
      status: member.status,
      progress: member.progress,
      name: member.name,
      short: member.short,
      initials: member.initials,
      completionPercent: member.completionPercent,
      applicationStatus: member.applicationStatus,
    })),
    pricing: {
      people: quote.people,
      firstPersonCop: quote.firstPersonCop,
      extraPeopleCop: quote.extraPeopleCop,
      serviceTotalCop: quote.serviceTotalCop,
      consularFeeUsd: quote.consularFeeUsd,
      consularFeeLabel: `USD 185 × ${quote.people}`,
    },
    capacity: { used: people.length, max: MAX_GROUP_MEMBERS },
    invites: ((inviteRows ?? []) as Parameters<typeof publicInvite>[0][]).map(publicInvite),
  };
}

export async function addGroupMember(
  admin: AdminClient,
  userId: string,
  email: string | null,
  payload: {
    isMinor?: boolean;
    guardianTravelerId?: string;
    guardianConsent?: boolean;
    givenNames?: string;
    surnames?: string;
  },
) {
  const workspace = await ensureOwnerWorkspace(admin, userId, email);
  if (await paidGroupMembershipLocked(admin, workspace.groupId)) {
    return { ok: false as const, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED };
  }
  const members = await loadMembers(admin, workspace.groupId);
  if (members.length >= 6) {
    return { ok: false as const, status: 400, error: "Un grupo admite máximo 6 personas" };
  }

  const isMinor = payload.isMinor === true;
  if (!isMinor) {
    return {
      ok: false as const,
      status: 400,
      error: "Invita a un adulto con un enlace privado. Solo puedes agregar menores a tu cargo.",
    };
  }
  if (isMinor) {
    if (!payload.guardianTravelerId) {
      return { ok: false as const, status: 400, error: "Un menor requiere representante" };
    }
    if (payload.guardianConsent !== true) {
      return { ok: false as const, status: 400, error: "Debes autorizar el tratamiento de los datos del menor" };
    }
    const guardian = members.find((member) => member.traveler_id === payload.guardianTravelerId);
    if (!guardian || guardian.is_minor) {
      return { ok: false as const, status: 400, error: "El representante debe ser un adulto del grupo" };
    }
  }

  const travelerId = newTravelerId();
  const provider = activeProvider();
  const dek = generateDek();
  const wrapped = await provider.wrapDek(dek, { travelerId });
  const created = await admin
    .from("travelers")
    .insert({
      id: travelerId,
      owner_id: userId,
      dek_wrapped: wrapped.wrapped,
      dek_provider: wrapped.provider,
      dek_version: wrapped.version,
    })
    .select("id")
    .single();
  if (created.error || !created.data) {
    return { ok: false as const, status: 500, error: "No se pudo agregar a la persona" };
  }

  const memberInsert = await admin.from("group_members").insert({
    group_id: workspace.groupId,
    traveler_id: travelerId,
    role: "acompanante",
    is_minor: isMinor,
    guardian_traveler_id: isMinor ? payload.guardianTravelerId ?? null : null,
  });
  if (memberInsert.error) {
    return { ok: false as const, status: 500, error: "No se pudo agregar a la persona" };
  }

  if (isMinor) {
    await admin.from("consent_logs").insert({
      subject_id: userId,
      purpose: "menor_representado",
      channel: "web",
      text_version: MINOR_REPRESENTATION_TEXT_VERSION,
      granted: true,
      hash: "pending",
      traveler_id: travelerId,
    });
    const recorded = await hasMinorRepresentationConsent(admin, userId, travelerId);
    if (!recorded) {
      return { ok: false as const, status: 500, error: "No se pudo registrar la autorización del menor" };
    }
  }

  const application = await ensureApplication(admin, travelerId, workspace.groupId);
  await ensureExpedienteStatus(admin, application);
  await supersedePendingPaymentLinks(admin, workspace.groupId);

  if (isMinor && (payload.givenNames || payload.surnames)) {
    const seed: Ds160Answers = {};
    if (payload.givenNames) seed.givenNames = payload.givenNames;
    if (payload.surnames) seed.surnames = payload.surnames;
    await saveTravelerAnswers(admin, userId, travelerId, seed);
  }

  return { ok: true as const, travelerId, group: await loadGroupState(admin, userId, email) };
}

export async function removeGroupMember(
  admin: AdminClient,
  userId: string,
  email: string | null,
  memberId: string,
) {
  const workspace = await ensureOwnerWorkspace(admin, userId, email);
  const members = await loadMembers(admin, workspace.groupId);
  const member = members.find((item) => item.traveler_id === memberId);
  if (!member) return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  if (member.role === "titular") {
    return { ok: false as const, status: 400, error: "No puedes quitar al titular del grupo" };
  }
  const { data: group } = await admin
    .from("travel_groups")
    .select("id, owner_id")
    .eq("id", workspace.groupId)
    .maybeSingle();
  if (!group || group.owner_id !== userId) {
    return { ok: false as const, status: 403, error: "Solo el titular puede quitar a una persona del grupo" };
  }
  if (await paidGroupMembershipLocked(admin, workspace.groupId)) {
    return { ok: false as const, status: 409, error: PAID_GROUP_MEMBERSHIP_LOCKED };
  }

  const traveler = await loadTravelerRecord(admin, memberId);
  if (!traveler) {
    return { ok: false as const, status: 404, error: "Viajero no encontrado" };
  }

  // Drop membership only. An invited adult keeps their own traveler, application, and vault.
  await admin.from("group_members").delete().eq("group_id", workspace.groupId).eq("traveler_id", memberId);
  await supersedePendingPaymentLinks(admin, workspace.groupId);
  return { ok: true as const, group: await loadGroupState(admin, userId, email) };
}
