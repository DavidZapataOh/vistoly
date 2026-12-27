import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  lookupActiveAgencyByCode,
  REFERRAL_COOKIE,
  referralCookieOptions,
  signReferralCode,
} from "@/lib/agencies/attribution";

export async function GET(
  request: Request,
  context: { params: Promise<{ codigo: string }> },
) {
  const origin = new URL(request.url).origin;
  const { codigo } = await context.params;

  try {
    const admin = createAdminClient();
    const agency = await lookupActiveAgencyByCode(admin, codigo ?? "");
    if (!agency) {
      return NextResponse.redirect(new URL("/", origin), 302);
    }

    const response = NextResponse.redirect(new URL("/escaner", origin), 302);
    response.cookies.set(REFERRAL_COOKIE, signReferralCode(agency.referral_code), referralCookieOptions());
    return response;
  } catch {
    return NextResponse.redirect(new URL("/", origin), 302);
  }
}
