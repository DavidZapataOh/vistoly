import type { Metadata } from "next";
import { ScannerApp } from "@/components/app/scanner-app";
import { isPermanentAccount } from "@/lib/auth/account-session";
import { readE2eSession } from "@/lib/auth/e2e-session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Diagnóstico gratuito visa B1/B2 · Vistoly",
};

async function signedIn(): Promise<boolean> {
  const e2e = await readE2eSession();
  if (e2e) return isPermanentAccount(e2e.claims);
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    return isPermanentAccount(data?.claims ?? null);
  } catch {
    return false;
  }
}

export default async function EscanerPage() {
  return <ScannerApp savedToAccount={await signedIn()} />;
}
