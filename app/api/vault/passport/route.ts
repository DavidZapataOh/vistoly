import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { parsePassportVaultPayload } from "@/lib/vault/passport-payload";
import { hasCurrentSensitiveConsent } from "@/lib/vault/sensitive-consent";

const SENSITIVE_CONSENT_REQUIRED =
  "Necesitas autorizar el tratamiento de los datos sensibles del pasaporte para continuar. Si prefieres, puedes escribir los datos a mano.";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const admin = createAdminClient();
    const allowed = await hasCurrentSensitiveConsent(admin, userId);
    if (!allowed) {
      return NextResponse.json({ error: SENSITIVE_CONSENT_REQUIRED }, { status: 403 });
    }

    const parsed = parsePassportVaultPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    return NextResponse.json(
      {
        status: "not_implemented",
        error: "El guardado del pasaporte se completa en el siguiente bloque.",
      },
      { status: 501 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Faltan NEXT_PUBLIC_SUPABASE") || message.includes("SERVICE_ROLE")) {
      return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
    }
    return NextResponse.json({ error: "No se pudo procesar el pasaporte" }, { status: 500 });
  }
}
