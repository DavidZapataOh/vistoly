import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function emailBelongsToExistingUser(admin: AdminClient, email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;

  const { data: profile } = await admin
    .from("profiles")
    .select("id")
    .eq("email", normalized)
    .limit(1)
    .maybeSingle();
  if (profile?.id) return true;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRole) return false;

  try {
    const response = await fetch(
      `${url}/auth/v1/admin/users?page=1&per_page=1&email=${encodeURIComponent(normalized)}`,
      {
        headers: {
          Authorization: `Bearer ${serviceRole}`,
          apikey: serviceRole,
        },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok) return false;
    const payload = (await response.json()) as { users?: Array<{ email?: string | null }> };
    return (payload.users ?? []).some((user) => (user.email ?? "").toLowerCase() === normalized);
  } catch {
    return false;
  }
}
