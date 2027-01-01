import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseTd3 } from "@/lib/mrz/parse";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { hasCurrentSensitiveConsent } from "@/lib/vault/sensitive-consent";
import { requireUserId } from "@/lib/vault/session";

function visionAvailable(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim());
}

export async function GET() {
  return NextResponse.json({ available: visionAvailable() });
}

export async function POST(request: Request) {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!(await hasPersonalDataConsent(admin, session.userId))) {
      return NextResponse.json({ error: "consent_required" }, { status: 403 });
    }
    const allowed = await hasCurrentSensitiveConsent(admin, session.userId);
    if (!allowed) {
      return NextResponse.json(
        { error: "Necesitas autorizar el tratamiento de los datos sensibles del pasaporte." },
        { status: 403 },
      );
    }

    if (body.fallbackAccepted !== true) {
      return NextResponse.json({ error: "Debes aceptar el respaldo de visión." }, { status: 400 });
    }

    if (!visionAvailable()) {
      return NextResponse.json({ available: false }, { status: 503 });
    }

    const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    if (!imageBase64) {
      return NextResponse.json({ error: "Falta la imagen" }, { status: 400 });
    }

    const apiKey = process.env.AI_GATEWAY_API_KEY!.trim();
    const mediaType =
      typeof body.imageMimeType === "string" && body.imageMimeType.startsWith("image/")
        ? body.imageMimeType
        : "image/jpeg";
    const dataUrl = imageBase64.startsWith("data:")
      ? imageBase64
      : `data:${mediaType};base64,${imageBase64}`;

    const gatewayResponse = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini",
        temperature: 0,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Read only the two MRZ lines from this passport image. Reply with the two lines and nothing else.",
              },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });

    if (!gatewayResponse.ok) {
      return NextResponse.json({ error: "No se pudo leer el pasaporte" }, { status: 502 });
    }

    const payload = (await gatewayResponse.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = payload.choices?.[0]?.message?.content ?? "";
    const parsed = parseTd3(text);
    return NextResponse.json({
      available: true,
      // A model can invent a letter, so here every check digit must match.
      ok: parsed.complete,
      fields: parsed.fields,
      checks: parsed.checks,
      errors: parsed.errors,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el pasaporte", { route: "vault/passport/vision" });
  }
}
