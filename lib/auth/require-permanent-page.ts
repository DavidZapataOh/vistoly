import { redirect } from "next/navigation";
import { isPermanentAccount } from "@/lib/auth/account-session";
import { readE2eSession } from "@/lib/auth/e2e-session";
import { cuentaPathForJourney } from "@/lib/auth/journey";
import { createClient } from "@/lib/supabase/server";

async function loadClaims() {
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

export async function redirectUnlessPermanentAccount(nextPath: string): Promise<void> {
  const claims = await loadClaims();
  if (isPermanentAccount(claims)) return;
  redirect(cuentaPathForJourney(nextPath));
}
