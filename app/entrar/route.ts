import { NextResponse } from "next/server";
import { isPermanentAccount, sessionUserId, type AccountClaims } from "@/lib/auth/account-session";
import { readE2eSession } from "@/lib/auth/e2e-session";
import { cuentaPathForJourney } from "@/lib/auth/journey";
import { ENTER_PATH } from "@/lib/auth/next-path";
import { loadAccountProgress, resolvePostSignInPath } from "@/lib/auth/post-sign-in";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

async function loadClaims(): Promise<AccountClaims> {
  const e2e = await readE2eSession();
  if (e2e) return e2e.claims;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    return data?.claims ?? null;
  } catch {
    return null;
  }
}

/** "Entrar" on the home page: everyone lands where they left off. */
export async function GET() {
  // A relative address keeps the host the person is on, and the session with it.
  const go = (path: string) =>
    new NextResponse(null, { status: 307, headers: { Location: path, "Cache-Control": "private, no-store" } });

  const claims = await loadClaims();
  const userId = sessionUserId(claims);
  if (!userId || !isPermanentAccount(claims)) return go(cuentaPathForJourney(ENTER_PATH));
  try {
    return go(resolvePostSignInPath(await loadAccountProgress(createAdminClient(), userId)));
  } catch {
    // Without an answer from the database, the dossier is the page that loses nothing.
    return go("/expediente");
  }
}
