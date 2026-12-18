import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hashIp,
  isConsentChannel,
  isConsentPurpose,
  isUuid,
  PERSONAL_DATA_TEXT_VERSION,
  SENSITIVE_DATA_TEXT_VERSION,
} from "@/lib/vault/consent";

function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
  return request.headers.get("x-real-ip");
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  if (!isConsentPurpose(body.purpose)) {
    return NextResponse.json({ error: "Propósito inválido" }, { status: 400 });
  }
  if (typeof body.granted !== "boolean") {
    return NextResponse.json({ error: "Falta granted" }, { status: 400 });
  }

  const channel = isConsentChannel(body.channel) ? body.channel : "web";
  const defaultVersion =
    body.purpose === "datos_sensibles" ? SENSITIVE_DATA_TEXT_VERSION : PERSONAL_DATA_TEXT_VERSION;
  const textVersion =
    typeof body.textVersion === "string" && body.textVersion.trim()
      ? body.textVersion.trim()
      : defaultVersion;

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const admin = createAdminClient();

    const { data: profile } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (!profile) {
      const email =
        typeof claimsData?.claims?.email === "string" ? claimsData.claims.email : null;
      const { error: profileError } = await admin.from("profiles").insert({ id: userId, email });
      if (profileError) {
        return NextResponse.json({ error: "No se pudo registrar la autorización" }, { status: 500 });
      }
    }

    const travelerIdProvided = body.travelerId !== undefined && body.travelerId !== null;
    let travelerId: string | null = null;

    if (body.purpose === "menor_representado") {
      if (!isUuid(body.travelerId)) {
        return NextResponse.json({ error: "travelerId inválido" }, { status: 400 });
      }
      travelerId = body.travelerId.trim();
      const { data: traveler, error: travelerError } = await admin
        .from("travelers")
        .select("id, owner_id")
        .eq("id", travelerId)
        .maybeSingle();
      if (travelerError) {
        return NextResponse.json({ error: "No se pudo registrar la autorización" }, { status: 500 });
      }
      if (!traveler) {
        return NextResponse.json({ error: "Viajero no encontrado" }, { status: 404 });
      }
      if (traveler.owner_id !== userId) {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
      }
    } else if (travelerIdProvided) {
      return NextResponse.json(
        { error: "travelerId solo aplica a menor_representado" },
        { status: 400 },
      );
    }

    const { data: inserted, error: insertError } = await admin
      .from("consent_logs")
      .insert({
        subject_id: userId,
        purpose: body.purpose,
        channel,
        text_version: textVersion,
        granted: body.granted,
        ip_hash: hashIp(clientIp(request)),
        hash: "pending",
        traveler_id: travelerId,
      })
      .select("id, hash, purpose, granted")
      .single();

    if (insertError || !inserted) {
      return NextResponse.json({ error: "No se pudo registrar la autorización" }, { status: 500 });
    }

    return NextResponse.json({
      id: inserted.id,
      hash: inserted.hash,
      purpose: inserted.purpose,
      granted: inserted.granted,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo registrar la autorización" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const { data, error } = await supabase
      .from("consent_logs")
      .select("purpose, granted, created_at, text_version")
      .eq("subject_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (error) {
      return NextResponse.json({ error: "No se pudo leer la autorización" }, { status: 500 });
    }

    const latest = new Map<string, { granted: boolean; textVersion: string }>();
    for (const row of data ?? []) {
      if (!latest.has(row.purpose)) {
        latest.set(row.purpose, { granted: row.granted, textVersion: row.text_version });
      }
    }

    const personal = latest.get("datos_personales");
    const sensitive = latest.get("datos_sensibles");

    return NextResponse.json({
      datos_personales: personal?.granted === true,
      datos_sensibles: sensitive?.granted === true,
      datos_personales_version: personal?.textVersion ?? null,
      datos_sensibles_version: sensitive?.textVersion ?? null,
      datos_sensibles_current:
        sensitive?.granted === true && sensitive.textVersion === SENSITIVE_DATA_TEXT_VERSION,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo leer la autorización" }, { status: 500 });
  }
}
