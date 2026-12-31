import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listPendingCheckoutTravelers } from "@/lib/ds160/service";
import { buildGroupQuote } from "@/lib/payments/orders";
import { PricingError } from "@/lib/payments/pricing";
import { captureHandledServerError } from "@/lib/observability/route-error";
import { requireUserId } from "@/lib/vault/session";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  const groupId = typeof body.groupId === "string" ? body.groupId : "";
  if (!groupId) {
    return NextResponse.json({ error: "Falta groupId" }, { status: 400 });
  }
  if (!isUuid(groupId)) {
    return NextResponse.json({ error: "groupId inválido" }, { status: 400 });
  }

  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;
    const userId = session.userId;
    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }

    const { data: group, error: groupError } = await admin
      .from("travel_groups")
      .select("id, owner_id")
      .eq("id", groupId)
      .maybeSingle();

    if (groupError) {
      await captureHandledServerError(groupError, { route: "checkout-quote" });
      return NextResponse.json({ error: "No se pudo cotizar" }, { status: 500 });
    }
    if (!group || group.owner_id !== userId) {
      return NextResponse.json({ error: "Grupo no encontrado" }, { status: 404 });
    }

    const { data: members, error: membersError } = await admin
      .from("group_members")
      .select("traveler_id, role")
      .eq("group_id", groupId);

    if (membersError) {
      await captureHandledServerError(membersError, { route: "checkout-quote" });
      return NextResponse.json({ error: "No se pudo cotizar" }, { status: 500 });
    }
    if (!members || members.length === 0) {
      return NextResponse.json({ error: "El grupo no tiene miembros" }, { status: 400 });
    }

    const pendingTravelers = await listPendingCheckoutTravelers(admin, groupId, userId);
    if (pendingTravelers.length > 0) {
      return NextResponse.json(
        {
          error: "dossier_not_ready",
          message: "El expediente todavía no está listo. Completa los campos obligatorios antes de cotizar el pago.",
          pendingTravelers,
        },
        { status: 409 },
      );
    }

    const travelerIds = members.map((member) => member.traveler_id);
    const { data: applications, error: applicationsError } = await admin
      .from("applications")
      .select("id, traveler_id, is_second_attempt, previous_application_id, status, created_at")
      .in("traveler_id", travelerIds)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (applicationsError) {
      await captureHandledServerError(applicationsError, { route: "checkout-quote" });
      return NextResponse.json({ error: "No se pudo cotizar" }, { status: 500 });
    }

    const latestByTraveler = new Map<string, (typeof applications)[number]>();
    for (const application of applications ?? []) {
      if (!latestByTraveler.has(application.traveler_id)) {
        latestByTraveler.set(application.traveler_id, application);
      }
    }

    const previousIds = [...latestByTraveler.values()]
      .map((application) => application.previous_application_id)
      .filter((id): id is string => typeof id === "string" && isUuid(id));

    const previousById = new Map<string, { id: string; traveler_id: string; status: string }>();
    if (previousIds.length > 0) {
      const { data: previousApplications, error: previousError } = await admin
        .from("applications")
        .select("id, traveler_id, status")
        .in("id", previousIds);

      if (previousError) {
        await captureHandledServerError(previousError, { route: "checkout-quote" });
        return NextResponse.json({ error: "No se pudo cotizar" }, { status: 500 });
      }

      for (const previous of previousApplications ?? []) {
        previousById.set(previous.id, previous);
      }
    }

    const secondAttemptByTraveler = new Map<string, boolean>();
    for (const travelerId of travelerIds) {
      const latest = latestByTraveler.get(travelerId);
      const previous = latest?.previous_application_id
        ? previousById.get(latest.previous_application_id)
        : undefined;
      const verified =
        latest?.is_second_attempt === true &&
        Boolean(latest.previous_application_id) &&
        previous?.traveler_id === travelerId &&
        previous.status === "negada_214b";
      secondAttemptByTraveler.set(travelerId, verified);
    }

    const ordered = [...members].sort((a, b) => {
      if (a.role === "titular") return -1;
      if (b.role === "titular") return 1;
      return 0;
    });

    const quote = buildGroupQuote({
      groupId,
      members: ordered.map((member) => ({
        isSecondAttempt: Boolean(secondAttemptByTraveler.get(member.traveler_id)),
      })),
      includeRadar: body.includeRadar === true,
      clientAmountCop: body.amountCop ?? body.amount ?? body.total,
    });

    return NextResponse.json(quote);
  } catch (error) {
    if (error instanceof PricingError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "No se pudo cotizar";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    await captureHandledServerError(error, { route: "checkout-quote" });
    return NextResponse.json({ error: "No se pudo cotizar" }, { status: 500 });
  }
}
