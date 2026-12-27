import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { agencyReferralUrl, referralQrSvg } from "@/lib/agencies/qr";
import { isReferralCodeFormat, normalizeReferralCode } from "@/lib/agencies/attribution";
import {
  DEFAULT_AGENCY_COMMISSION_RATE_BPS,
  commissionRateBpsOrDefault,
} from "@/lib/agencies/commission";
import { ensureProfile } from "@/lib/vault/travelers";

type AdminClient = SupabaseClient<Database>;

export type AgencyRecord = {
  id: string;
  name: string;
  rnt_number: string;
  referral_code: string;
  commission_rate_bps: number;
  brand_accent_hex: string | null;
  status: "active" | "suspended";
  created_at: string;
};

export type AgencyClientProgress = {
  agency_id: string;
  group_id: string;
  client_code: string;
  people_count: number;
  stage: string;
  completion_percent: number;
  ds160_paid: boolean;
  radar_status: string;
  attributed_at: string | null;
  last_activity_at: string | null;
};

export const ZERO_PII_PROGRESS_KEYS = [
  "agency_id",
  "group_id",
  "client_code",
  "people_count",
  "stage",
  "completion_percent",
  "ds160_paid",
  "radar_status",
  "attributed_at",
  "last_activity_at",
] as const;

const FORBIDDEN_PII_KEYS = [
  "name",
  "email",
  "phone",
  "passport",
  "givenNames",
  "surnames",
  "answers",
  "vault",
  "display_name",
];

export function isValidRnt(rnt: string): boolean {
  return /^[0-9]{4,12}$/.test(rnt.trim());
}

export function generateReferralCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

export function assertZeroPiiProgress(row: Record<string, unknown>): boolean {
  const keys = Object.keys(row);
  if (!ZERO_PII_PROGRESS_KEYS.every((key) => keys.includes(key))) return false;
  if (keys.some((key) => FORBIDDEN_PII_KEYS.includes(key))) return false;
  return keys.every((key) => (ZERO_PII_PROGRESS_KEYS as readonly string[]).includes(key));
}

async function membershipForUser(admin: AdminClient, userId: string) {
  const { data } = await admin
    .from("agency_members")
    .select("agency_id, user_id, role, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data;
}

export async function loadAgencyPortal(admin: AdminClient, userId: string, origin?: string) {
  const membership = await membershipForUser(admin, userId);
  if (!membership) {
    return { ok: true as const, needsOnboarding: true as const };
  }

  const { data: agency } = await admin
    .from("agencies")
    .select("id, name, rnt_number, referral_code, commission_rate_bps, brand_accent_hex, status, created_at")
    .eq("id", membership.agency_id)
    .maybeSingle();
  if (!agency) return { ok: false as const, status: 404, error: "Agencia no encontrada" };

  const { data: members } = await admin
    .from("agency_members")
    .select("agency_id, user_id, role, created_at")
    .eq("agency_id", agency.id);

  const { data: progressRows } = await admin
    .from("agency_client_progress")
    .select(
      "agency_id, group_id, client_code, people_count, stage, completion_percent, ds160_paid, radar_status, attributed_at, last_activity_at",
    )
    .eq("agency_id", agency.id);

  let clients = (progressRows ?? []) as AgencyClientProgress[];
  if (clients.length === 0) {
    clients = await fallbackClientProgress(admin, agency.id);
  }

  const { data: commissions } = await admin
    .from("agency_commissions")
    .select("id, agency_id, order_id, group_id, order_amount_cop, commission_rate_bps, commission_cop, status, created_at")
    .eq("agency_id", agency.id)
    .order("created_at", { ascending: false });

  const attributedClients = clients.length;
  const inProgress = clients.filter((row) => !row.ds160_paid).length;
  const paid = clients.filter((row) => row.ds160_paid).length;
  const commissionTotal = (commissions ?? [])
    .filter((row) => row.status !== "void")
    .reduce((sum, row) => sum + Number(row.commission_cop ?? 0), 0);

  const referralUrl = agencyReferralUrl(agency.referral_code, origin);

  return {
    ok: true as const,
    needsOnboarding: false as const,
    agency: {
      id: agency.id,
      name: agency.name,
      rntNumber: agency.rnt_number,
      referralCode: agency.referral_code,
      commissionRateBps: commissionRateBpsOrDefault(agency.commission_rate_bps),
      brandAccentHex: agency.brand_accent_hex,
      status: agency.status,
      role: membership.role,
    },
    members: (members ?? []).map((row) => ({ role: row.role, createdAt: row.created_at })),
    referralUrl,
    qrSvg: referralQrSvg(referralUrl),
    kpis: {
      attributedClients,
      inProgress,
      paid,
      commissionTotalCop: commissionTotal,
    },
    clients: clients.map((row) => ({
      agencyId: row.agency_id,
      groupId: row.group_id,
      clientCode: row.client_code,
      peopleCount: row.people_count,
      stage: row.stage,
      completionPercent: row.completion_percent,
      ds160Paid: row.ds160_paid,
      radarStatus: row.radar_status,
      attributedAt: row.attributed_at,
      lastActivityAt: row.last_activity_at,
    })),
    commissions: (commissions ?? []).map((row) => ({
      id: row.id,
      orderAmountCop: row.order_amount_cop,
      commissionRateBps: row.commission_rate_bps,
      commissionCop: row.commission_cop,
      status: row.status,
      createdAt: row.created_at,
    })),
  };
}

async function fallbackClientProgress(admin: AdminClient, agencyId: string): Promise<AgencyClientProgress[]> {
  const { data: groups } = await admin
    .from("travel_groups")
    .select("id, agency_id, attributed_at, radar_paid_at, created_at")
    .eq("agency_id", agencyId);

  const rows: AgencyClientProgress[] = [];
  for (const group of groups ?? []) {
    const { data: members } = await admin.from("group_members").select("traveler_id").eq("group_id", group.id);
    const { data: applications } = await admin
      .from("applications")
      .select("status, ds160_progress, last_activity_at")
      .eq("group_id", group.id);
    const { data: orders } = await admin
      .from("orders")
      .select("kind, status")
      .eq("group_id", group.id);
    const { data: radar } = await admin
      .from("radar_subscriptions")
      .select("status")
      .eq("group_id", group.id)
      .maybeSingle();

    const percents = (applications ?? []).map((application) => {
      const done = Number((application.ds160_progress as { chapters_done?: number } | null)?.chapters_done ?? 0);
      const total = Number((application.ds160_progress as { chapters_total?: number } | null)?.chapters_total ?? 10);
      return total <= 0 ? 0 : (done / total) * 100;
    });
    const completion =
      percents.length === 0 ? 0 : Math.round(percents.reduce((sum, value) => sum + value, 0) / percents.length);
    const statuses = (applications ?? []).map((application) => application.status);
    const lastActivity =
      (applications ?? [])
        .map((application) => application.last_activity_at)
        .filter(Boolean)
        .sort()
        .at(-1) ?? group.created_at;

    rows.push({
      agency_id: agencyId,
      group_id: group.id,
      client_code: clientCodeForGroup(group.id),
      people_count: (members ?? []).length,
      stage: stageFromStatuses(statuses),
      completion_percent: completion,
      ds160_paid: (orders ?? []).some((order) => order.kind === "ds160" && order.status === "pagado"),
      radar_status: radar?.status ?? (group.radar_paid_at ? "paused" : "none"),
      attributed_at: group.attributed_at,
      last_activity_at: lastActivity,
    });
  }
  return rows;
}

export function clientCodeForGroup(groupId: string): string {
  return `VIS-${createHash("sha256").update(groupId, "utf8").digest("hex").slice(0, 6).toUpperCase()}`;
}

function stageFromStatuses(statuses: string[]): string {
  if (statuses.includes("aprobada")) return "aprobada";
  if (statuses.includes("negada_214b") || statuses.includes("segundo_intento")) return "segundo_intento";
  if (statuses.includes("entrevista")) return "entrevista";
  if (statuses.includes("firmado")) return "firmado";
  if (statuses.length > 0 && statuses.every((status) => ["pagado", "firmado", "entrevista", "aprobada"].includes(status))) {
    return "pagado";
  }
  if (statuses.length > 0 && statuses.every((status) => ["ds160_listo", "pagado", "firmado"].includes(status))) {
    return "ds160_listo";
  }
  if (statuses.some((status) => status === "expediente" || status === "ds160_listo")) return "expediente";
  return "escaner";
}

export async function onboardAgency(
  admin: AdminClient,
  userId: string,
  email: string | null,
  input: { name?: string; rntNumber?: string; referralCode?: string; brandAccentHex?: string | null },
) {
  await ensureProfile(admin, userId, email);
  const existing = await membershipForUser(admin, userId);
  if (existing) return { ok: false as const, status: 409, error: "Ya perteneces a una agencia" };

  const name = input.name?.trim() ?? "";
  const rntNumber = input.rntNumber?.trim() ?? "";
  if (name.length < 2 || name.length > 120) {
    return { ok: false as const, status: 400, error: "Escribe el nombre comercial de la agencia" };
  }
  if (!isValidRnt(rntNumber)) {
    return { ok: false as const, status: 400, error: "El RNT debe tener entre 4 y 12 dígitos" };
  }

  let referralCode = input.referralCode ? normalizeReferralCode(input.referralCode) : generateReferralCode();
  if (!isReferralCodeFormat(referralCode)) {
    return { ok: false as const, status: 400, error: "El código debe tener 4 a 16 letras o números" };
  }

  const accent = input.brandAccentHex?.trim() || null;
  if (accent && !/^#[0-9A-Fa-f]{6}$/.test(accent)) {
    return { ok: false as const, status: 400, error: "El color de marca debe ser un hex de 6 dígitos" };
  }

  const { data: rntTaken } = await admin.from("agencies").select("id").eq("rnt_number", rntNumber).maybeSingle();
  if (rntTaken) return { ok: false as const, status: 409, error: "Ese RNT ya está registrado" };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: codeTaken } = await admin.from("agencies").select("id").eq("referral_code", referralCode).maybeSingle();
    if (!codeTaken) break;
    if (input.referralCode) {
      return { ok: false as const, status: 409, error: "Ese código de referido ya está en uso" };
    }
    referralCode = generateReferralCode();
  }

  const created = await admin
    .from("agencies")
    .insert({
      name,
      rnt_number: rntNumber,
      referral_code: referralCode,
      commission_rate_bps: DEFAULT_AGENCY_COMMISSION_RATE_BPS,
      brand_accent_hex: accent,
      status: "active",
    })
    .select("id, name, rnt_number, referral_code, commission_rate_bps, brand_accent_hex, status, created_at")
    .single();
  if (created.error || !created.data) {
    return { ok: false as const, status: 500, error: "No se pudo registrar la agencia" };
  }

  const memberInsert = await admin.from("agency_members").insert({
    agency_id: created.data.id,
    user_id: userId,
    role: "owner",
  });
  if (memberInsert.error) {
    return { ok: false as const, status: 500, error: "No se pudo vincular al titular de la agencia" };
  }

  return { ok: true as const, agencyId: created.data.id };
}

export async function updateAgencyProfile(
  admin: AdminClient,
  userId: string,
  input: { name?: string; brandAccentHex?: string | null },
) {
  const membership = await membershipForUser(admin, userId);
  if (!membership) return { ok: false as const, status: 404, error: "Agencia no encontrada" };
  if (membership.role !== "owner") {
    return { ok: false as const, status: 403, error: "Solo el titular de la agencia puede editar el perfil" };
  }

  const patch: { name?: string; brand_accent_hex?: string | null } = {};
  if (typeof input.name === "string") {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120) {
      return { ok: false as const, status: 400, error: "Escribe el nombre comercial de la agencia" };
    }
    patch.name = name;
  }
  if (input.brandAccentHex !== undefined) {
    const accent = input.brandAccentHex?.trim() || null;
    if (accent && !/^#[0-9A-Fa-f]{6}$/.test(accent)) {
      return { ok: false as const, status: 400, error: "El color de marca debe ser un hex de 6 dígitos" };
    }
    patch.brand_accent_hex = accent;
  }

  const { error } = await admin.from("agencies").update(patch).eq("id", membership.agency_id);
  if (error) return { ok: false as const, status: 500, error: "No se pudo actualizar la agencia" };
  return { ok: true as const };
}
