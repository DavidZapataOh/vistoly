import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildGroupQuote } from "@/lib/payments/orders";
import { PricingError } from "@/lib/payments/pricing";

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

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const { data: group, error: groupError } = await supabase
      .from("travel_groups")
      .select("id, owner_id")
      .eq("id", groupId)
      .maybeSingle();

    if (groupError || !group || group.owner_id !== userId) {
      return NextResponse.json({ error: "Grupo no encontrado" }, { status: 404 });
    }

    const { data: members, error: membersError } = await supabase
      .from("group_members")
      .select("traveler_id, role")
      .eq("group_id", groupId);

    if (membersError || !members || members.length === 0) {
      return NextResponse.json({ error: "El grupo no tiene miembros" }, { status: 400 });
    }

    const travelerIds = members.map((member) => member.traveler_id);
    const { data: applications } = await supabase
      .from("applications")
      .select("traveler_id, is_second_attempt, status")
      .in("traveler_id", travelerIds)
      .eq("group_id", groupId);

    const secondAttemptByTraveler = new Map(
      (applications ?? []).map((application) => [
        application.traveler_id,
        Boolean(application.is_second_attempt) || application.status === "negada_214b" || application.status === "segundo_intento",
      ]),
    );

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
    return NextResponse.json({ error: "No se pudo cotizar" }, { status: 500 });
  }
}
