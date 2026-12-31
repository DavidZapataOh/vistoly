import { NextResponse } from "next/server";
import { emailBelongsToExistingUser } from "@/lib/auth/email-lookup";
import { MAGIC_LINK_FAILED_COPY, MAGIC_LINK_RATE_LIMIT_COPY, sendAccountMagicLink } from "@/lib/auth/email-sign-in";
import { sanitizeNextPath } from "@/lib/auth/next-path";
import { capturedRouteError } from "@/lib/observability/route-error";
import { consumeRateLimit, clientIp } from "@/lib/security/rate-limit";
import { TURNSTILE_ACCOUNT_ACTION, verifyTurnstileToken } from "@/lib/security/turnstile";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function genericSent() {
  return NextResponse.json({ status: "sent" });
}

export async function POST(request: Request) {
  let body: { email?: unknown; redirectTo?: unknown; turnstileToken?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; redirectTo?: unknown; turnstileToken?: unknown };
  } catch {
    return NextResponse.json({ error: MAGIC_LINK_FAILED_COPY }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: MAGIC_LINK_FAILED_COPY }, { status: 400 });
  }

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const admin = createAdminClient();
    const ip = clientIp(request);
    const allowed = await consumeRateLimit(admin, `magic-link:${ip}`, 8, 60);
    if (!allowed) {
      return NextResponse.json({ error: MAGIC_LINK_RATE_LIMIT_COPY }, { status: 429 });
    }

    const turnstile = await verifyTurnstileToken({
      token: body.turnstileToken,
      ip,
      expectedAction: TURNSTILE_ACCOUNT_ACTION,
    });
    if (!turnstile.ok) {
      return NextResponse.json({ error: "No se pudo verificar el desafío antiabuso" }, { status: 403 });
    }

    const origin = new URL(request.url).origin;
    const redirectTo =
      typeof body.redirectTo === "string" && body.redirectTo.startsWith(origin)
        ? body.redirectTo
        : `${origin}/auth/callback?next=${encodeURIComponent(sanitizeNextPath(null, origin))}`;

    const isAnonymous = claimsData?.claims?.is_anonymous === true;
    const existing = isAnonymous ? await emailBelongsToExistingUser(admin, email) : false;

    if (isAnonymous && existing) {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo, shouldCreateUser: false },
      });
      if (error?.code === "over_email_send_rate_limit") {
        return NextResponse.json({ error: MAGIC_LINK_RATE_LIMIT_COPY }, { status: 429 });
      }
      return genericSent();
    }

    const { error } = await sendAccountMagicLink(supabase, {
      email,
      redirectTo,
      isAnonymous: isAnonymous && !existing,
    });
    if (error?.code === "over_email_send_rate_limit") {
      return NextResponse.json({ error: MAGIC_LINK_RATE_LIMIT_COPY }, { status: 429 });
    }
    return genericSent();
  } catch (error) {
    return capturedRouteError(error, MAGIC_LINK_FAILED_COPY, { route: "magic-link" });
  }
}
