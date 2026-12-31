import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { commissionCop } from "@/lib/agencies/commission";

export { commissionCop };

type AdminClient = SupabaseClient<Database>;

export const REFERRAL_COOKIE = "vistoly_ref";
export const REFERRAL_MAX_AGE_SECONDS = 7_776_000;

export type ReferralCookieOptions = {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  maxAge: number;
  path: "/";
};

export function referralCookieOptions(nodeEnv = process.env.NODE_ENV): ReferralCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: nodeEnv === "production",
    maxAge: REFERRAL_MAX_AGE_SECONDS,
    path: "/",
  };
}

function cookieSecret(): string {
  return (
    process.env.AFFILIATE_COOKIE_SECRET ||
    process.env.CRON_SECRET ||
    process.env.VAULT_MASTER_KEY_ENV ||
    (process.env.NODE_ENV === "test" ? "vistoly-test-affiliate-secret" : "")
  );
}

export function normalizeReferralCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isReferralCodeFormat(code: string): boolean {
  return /^[A-Z0-9]{4,16}$/.test(normalizeReferralCode(code));
}

export function signReferralCode(code: string, secret = cookieSecret()): string {
  const normalized = normalizeReferralCode(code);
  const signature = createHmac("sha256", secret).update(normalized, "utf8").digest("base64url");
  return `${normalized}.${signature}`;
}

export function verifyReferralCookie(value: string | null | undefined, secret = cookieSecret()): string | null {
  if (!value || !secret) return null;
  const separator = value.lastIndexOf(".");
  if (separator <= 0) return null;
  const code = normalizeReferralCode(value.slice(0, separator));
  const signature = value.slice(separator + 1);
  if (!isReferralCodeFormat(code) || !signature) return null;
  const expected = createHmac("sha256", secret).update(code, "utf8").digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return code;
}

export async function lookupActiveAgencyByCode(admin: AdminClient, code: string) {
  const referralCode = normalizeReferralCode(code);
  if (!isReferralCodeFormat(referralCode)) return null;
  const { data } = await admin
    .from("agencies")
    .select("id, name, referral_code, status, commission_rate_bps, brand_accent_hex, rnt_number")
    .eq("referral_code", referralCode)
    .maybeSingle();
  if (!data || data.status !== "active") return null;
  return data;
}

export async function attributeGroupIfNeeded(
  admin: AdminClient,
  groupId: string,
  cookieValue: string | null | undefined,
) {
  const code = verifyReferralCookie(cookieValue);
  if (!code) return { attributed: false as const };

  const { data: group } = await admin
    .from("travel_groups")
    .select("id, owner_id, agency_id, attributed_at")
    .eq("id", groupId)
    .maybeSingle();
  if (!group) return { attributed: false as const };
  if (group.agency_id) return { attributed: false as const, alreadyAttributed: true as const };

  const agency = await lookupActiveAgencyByCode(admin, code);
  if (!agency) return { attributed: false as const };

  const { data: membership } = await admin
    .from("agency_members")
    .select("agency_id, user_id")
    .eq("agency_id", agency.id)
    .eq("user_id", group.owner_id)
    .maybeSingle();
  if (membership) return { attributed: false as const, selfReferral: true as const };

  const attributedAt = new Date().toISOString();
  const { error } = await admin
    .from("travel_groups")
    .update({ agency_id: agency.id, attributed_at: attributedAt })
    .eq("id", groupId)
    .is("agency_id", null);
  if (error) return { attributed: false as const };
  return { attributed: true as const, agencyId: agency.id, attributedAt };
}

export async function readReferralCookieFromStore(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers");
    const store = await cookies();
    return store.get(REFERRAL_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

export async function attributeGroupFromRequest(admin: AdminClient, groupId: string) {
  const cookieValue = await readReferralCookieFromStore();
  return attributeGroupIfNeeded(admin, groupId, cookieValue);
}

