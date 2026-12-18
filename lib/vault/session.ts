import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function requireUserId(): Promise<
  { ok: true; userId: string; email: string | null } | { ok: false; response: NextResponse }
> {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (claimsError || !userId) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sesión requerida" }, { status: 401 }),
    };
  }
  const email = typeof claimsData?.claims?.email === "string" ? claimsData.claims.email : null;
  return { ok: true, userId, email };
}

export function unconfiguredResponse(error: unknown): NextResponse | null {
  const message = error instanceof Error ? error.message : "";
  if (
    message.includes("Faltan NEXT_PUBLIC_SUPABASE") ||
    message.includes("SERVICE_ROLE") ||
    message.includes("VAULT_MASTER_KEY") ||
    message.includes("KMS_KEY_ID")
  ) {
    return NextResponse.json({ error: "Supabase no está configurado" }, { status: 503 });
  }
  return null;
}
