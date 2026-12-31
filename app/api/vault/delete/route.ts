import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { cryptoShredAccount } from "@/lib/vault/delete-account";
import { DELETE_CONFIRMATION_PHRASE } from "@/lib/vault/passport-payload";
import { requireUserId } from "@/lib/vault/session";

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

    if (body.confirmation !== DELETE_CONFIRMATION_PHRASE) {
      return NextResponse.json(
        { error: "Escribe ELIMINAR MI CUENTA para confirmar." },
        { status: 400 },
      );
    }

    const admin = createAdminClient();
    const { consumeRateLimit, RATE_LIMIT_UNAVAILABLE } = await import("@/lib/security/rate-limit");
    if (!(await consumeRateLimit(admin, `vault-delete:${session.userId}`, 4, 60))) {
      return NextResponse.json({ error: RATE_LIMIT_UNAVAILABLE }, { status: 429 });
    }
    const result = await cryptoShredAccount(admin, session.userId);

    try {
      const supabase = await createClient();
      await supabase.auth.signOut();
    } catch {
      // Session cookies may already be invalid after auth disable.
    }

    return NextResponse.json(result);
  } catch (error) {
    return capturedRouteError(error, "No se pudo eliminar la cuenta", { route: "vault/delete" });
  }
}
