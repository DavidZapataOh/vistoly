import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_AGENCY_COMMISSION_RATE_BPS } from "@/lib/agencies/commission";
import { loadAgencyPortal, onboardAgency, updateAgencyProfile } from "@/lib/agencies/portal";
import { requireUserId, unconfiguredResponse } from "@/lib/vault/session";

function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  return process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || url.origin;
}

export async function GET(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const admin = createAdminClient();
    const portal = await loadAgencyPortal(admin, session.userId, requestOrigin(request));
    if (!portal.ok) return NextResponse.json({ error: portal.error }, { status: portal.status });
    return NextResponse.json(withDefaultCommission(portal));
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo leer el portal" }, { status: 500 });
  }
}

function withDefaultCommission<T extends { needsOnboarding?: boolean; agency?: { commissionRateBps?: number } }>(
  portal: T,
): T {
  if (!portal.agency) return portal;
  return {
    ...portal,
    agency: {
      ...portal.agency,
      commissionRateBps: portal.agency.commissionRateBps ?? DEFAULT_AGENCY_COMMISSION_RATE_BPS,
    },
  };
}

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const created = await onboardAgency(admin, session.userId, session.email, {
      name: typeof body.name === "string" ? body.name : "",
      rntNumber: typeof body.rntNumber === "string" ? body.rntNumber : "",
      referralCode: typeof body.referralCode === "string" ? body.referralCode : undefined,
      brandAccentHex: typeof body.brandAccentHex === "string" ? body.brandAccentHex : null,
    });
    if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status });

    const portal = await loadAgencyPortal(admin, session.userId, requestOrigin(request));
    if (!portal.ok) return NextResponse.json({ error: portal.error }, { status: portal.status });
    return NextResponse.json(withDefaultCommission(portal));
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo registrar la agencia" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const updated = await updateAgencyProfile(admin, session.userId, {
      name: typeof body.name === "string" ? body.name : undefined,
      brandAccentHex:
        body.brandAccentHex === null ? null : typeof body.brandAccentHex === "string" ? body.brandAccentHex : undefined,
    });
    if (!updated.ok) return NextResponse.json({ error: updated.error }, { status: updated.status });

    const portal = await loadAgencyPortal(admin, session.userId, requestOrigin(request));
    if (!portal.ok) return NextResponse.json({ error: portal.error }, { status: portal.status });
    return NextResponse.json(withDefaultCommission(portal));
  } catch (error) {
    return unconfiguredResponse(error) ?? NextResponse.json({ error: "No se pudo actualizar la agencia" }, { status: 500 });
  }
}
