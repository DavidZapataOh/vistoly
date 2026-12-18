"use client";

import { createClient } from "@/lib/supabase/browser";

export async function ensureAnonymousSession(): Promise<{ userId: string | null; configured: boolean }> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return { userId: null, configured: false };
  }

  const supabase = createClient();
  const { data: existing } = await supabase.auth.getClaims();
  if (existing?.claims?.sub) {
    return { userId: existing.claims.sub, configured: true };
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    return { userId: null, configured: true };
  }
  return { userId: data.user.id, configured: true };
}
