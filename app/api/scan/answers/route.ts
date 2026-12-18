import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { encryptWithDek, generateDek, serializeCipher } from "@/lib/vault/crypto";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { US_B1B2_CO_SCHEMA, evaluateThermometer } from "@/lib/visa-engine/thermometer";
import type { Answers } from "@/lib/visa-engine/types";
import type { Json } from "@/lib/db/types";

async function latestPersonalConsent(admin: ReturnType<typeof createAdminClient>, userId: string) {
  const { data } = await admin
    .from("consent_logs")
    .select("granted")
    .eq("subject_id", userId)
    .eq("purpose", "datos_personales")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.granted === true;
}

export async function POST(request: Request) {
  let body: { answers?: Answers };
  try {
    body = (await request.json()) as { answers?: Answers };
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  const answers = body.answers ?? {};

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const admin = createAdminClient();
    const allowed = await latestPersonalConsent(admin, userId);
    if (!allowed) {
      return NextResponse.json({ persisted: false, reason: "consent_required" }, { status: 200 });
    }

    const { data: profile } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (!profile) {
      await admin.from("profiles").insert({ id: userId });
    }

    const { error: schemaError } = await admin.from("visa_schemas").upsert({
      id: US_B1B2_CO_SCHEMA.visa,
      version: US_B1B2_CO_SCHEMA.version,
      destination: "US",
      origin_packs: US_B1B2_CO_SCHEMA.originPacks,
      cards_json: US_B1B2_CO_SCHEMA.cards as unknown as Json,
      rules_json: US_B1B2_CO_SCHEMA.rules as unknown as Json,
    });
    if (schemaError) {
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    let { data: group } = await admin
      .from("travel_groups")
      .select("id")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!group) {
      const created = await admin.from("travel_groups").insert({ owner_id: userId }).select("id").single();
      group = created.data;
    }
    if (!group) {
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    let { data: traveler } = await admin
      .from("travelers")
      .select("id, dek_wrapped")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const provider = createEnvKeyProvider();
    let dek: Buffer;
    if (!traveler) {
      dek = generateDek();
      const wrapped = await provider.wrapDek(dek);
      const created = await admin
        .from("travelers")
        .insert({
          owner_id: userId,
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
        })
        .select("id, dek_wrapped")
        .single();
      traveler = created.data;
    } else if (traveler.dek_wrapped) {
      dek = await provider.unwrapDek(traveler.dek_wrapped);
    } else {
      dek = generateDek();
      const wrapped = await provider.wrapDek(dek);
      await admin
        .from("travelers")
        .update({ dek_wrapped: wrapped.wrapped, dek_provider: "env" })
        .eq("id", traveler.id);
    }

    if (!traveler) {
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    const { error: memberError } = await admin.from("group_members").upsert({
      group_id: group.id,
      traveler_id: traveler.id,
      role: "titular",
    });
    if (memberError) {
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    const cipher = encryptWithDek(JSON.stringify(answers), dek, 1);
    const thermometer = evaluateThermometer(answers);
    const axisWords = Object.fromEntries(
      Object.entries(thermometer.axes).map(([axis, value]) => [axis, value.word]),
    ) as Json;

    const { data: existing } = await admin
      .from("applications")
      .select("id")
      .eq("traveler_id", traveler.id)
      .eq("group_id", group.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing) {
      const { error: updateError } = await admin
        .from("applications")
        .update({ answers_enc: serializeCipher(cipher), axis_words: axisWords })
        .eq("id", existing.id);
      if (updateError) {
        return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
      }
    } else {
      const { error: insertError } = await admin.from("applications").insert({
        traveler_id: traveler.id,
        group_id: group.id,
        schema_id: US_B1B2_CO_SCHEMA.visa,
        schema_version: US_B1B2_CO_SCHEMA.version,
        answers_enc: serializeCipher(cipher),
        axis_words: axisWords,
      });
      if (insertError) {
        return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
      }
    }

    return NextResponse.json({ persisted: true, groupId: group.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (
      message.includes("Faltan NEXT_PUBLIC_SUPABASE") ||
      message.includes("SERVICE_ROLE") ||
      message.includes("VAULT_MASTER_KEY")
    ) {
      return NextResponse.json({ persisted: false, reason: "unconfigured" }, { status: 200 });
    }
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
}
