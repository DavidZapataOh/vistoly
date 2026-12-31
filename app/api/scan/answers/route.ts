import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { encryptWithDek, generateDek, serializeCipher } from "@/lib/vault/crypto";
import { activeProvider, providerFor } from "@/lib/vault/keys";
import { evaluateDiagnostic, pillarAxisWords } from "@/lib/visa-engine/evaluate";
import { answersToPayload, validateScanPayload } from "@/lib/visa-engine/parse-answers";
import { SCAN_QUESTIONS, US_B1B2_CO_SCHEMA } from "@/lib/visa-engine/questions";
import type { Json } from "@/lib/db/types";
import { attributeGroupFromRequest } from "@/lib/agencies/attribution";
import { captureHandledServerError } from "@/lib/observability/route-error";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { loadSavedScanAnswers } from "@/lib/scan/load-saved";

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }
    const answers = await loadSavedScanAnswers(createAdminClient(), userId);
    return NextResponse.json({ answers: answers ?? {} });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (
      message.includes("Faltan NEXT_PUBLIC_SUPABASE") ||
      message.includes("SERVICE_ROLE") ||
      message.includes("VAULT_MASTER_KEY") ||
      message.includes("KMS_KEY_ID")
    ) {
      return NextResponse.json({ answers: {} });
    }
    await captureHandledServerError(error, { route: "scan-answers-get" });
    return NextResponse.json({ error: "No se pudo leer el diagnóstico" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: { answers?: unknown };
  try {
    body = (await request.json()) as { answers?: unknown };
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  const parsed = validateScanPayload(body.answers ?? {});
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const answers = answersToPayload(parsed.answers);

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const admin = createAdminClient();
    const allowed = await hasPersonalDataConsent(admin, userId);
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
      cards_json: SCAN_QUESTIONS as unknown as Json,
      rules_json: [] as unknown as Json,
    });
    if (schemaError) {
      await captureHandledServerError(schemaError, { route: "scan-answers" });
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
      await captureHandledServerError(new Error("scan answers group missing"), { route: "scan-answers" });
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }
    await attributeGroupFromRequest(admin, group.id);

    let { data: traveler } = await admin
      .from("travelers")
      .select("id, dek_wrapped, dek_provider, dek_version")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    let dek: Buffer;
    if (!traveler) {
      const travelerId = randomUUID();
      const provider = activeProvider();
      dek = generateDek();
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
        .select("id, dek_wrapped, dek_provider, dek_version")
        .single();
      traveler = created.data;
    } else if (traveler.dek_wrapped) {
      const provider = providerFor(traveler.dek_provider);
      dek = await provider.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
    } else {
      const provider = activeProvider();
      dek = generateDek();
      const wrapped = await provider.wrapDek(dek, { travelerId: traveler.id });
      await admin
        .from("travelers")
        .update({
          dek_wrapped: wrapped.wrapped,
          dek_provider: wrapped.provider,
          dek_version: wrapped.version,
        })
        .eq("id", traveler.id);
    }

    if (!traveler) {
      await captureHandledServerError(new Error("scan answers traveler missing"), { route: "scan-answers" });
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    const { error: memberError } = await admin.from("group_members").upsert({
      group_id: group.id,
      traveler_id: traveler.id,
      role: "titular",
    });
    if (memberError) {
      await captureHandledServerError(memberError, { route: "scan-answers" });
      return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    const cipher = encryptWithDek(JSON.stringify(answers), dek, traveler.dek_version ?? 1);
    const diagnostic = evaluateDiagnostic(parsed.answers);
    const axisWords = pillarAxisWords(diagnostic) as Json;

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
        await captureHandledServerError(updateError, { route: "scan-answers" });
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
        await captureHandledServerError(insertError, { route: "scan-answers" });
        return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
      }
    }

    return NextResponse.json({ persisted: true, groupId: group.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (
      message.includes("Faltan NEXT_PUBLIC_SUPABASE") ||
      message.includes("SERVICE_ROLE") ||
      message.includes("VAULT_MASTER_KEY") ||
      message.includes("KMS_KEY_ID")
    ) {
      return NextResponse.json({ persisted: false, reason: "unconfigured" }, { status: 200 });
    }
    await captureHandledServerError(error, { route: "scan-answers" });
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
}
