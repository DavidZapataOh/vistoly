import { NextResponse } from "next/server";
import { loadAccountProgress, resolvePostSignInPath } from "@/lib/auth/post-sign-in";
import { capturedRouteError } from "@/lib/observability/route-error";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });
    }

    const progress = await loadAccountProgress(createAdminClient(), userId);
    const path = resolvePostSignInPath({
      next: url.searchParams.get("next"),
      origin: url.origin,
      hasDossier: progress.hasDossier,
      hasDiagnosis: progress.hasDiagnosis,
    });
    return NextResponse.json({ path });
  } catch (error) {
    return capturedRouteError(error, "No se pudo continuar", { route: "auth-destination" });
  }
}
