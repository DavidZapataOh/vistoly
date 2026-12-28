import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

export async function consumeRateLimit(
  admin: AdminClient,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const { data, error } = await admin.rpc("consume_rate_limit", {
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    // During a rolling deploy the function may not exist yet. Keep checkout up,
    // then fail closed for unexpected limiter errors after the migration lands.
    if (/could not find|does not exist|schema cache|unknown_rpc/i.test(error.message)) {
      return true;
    }
    return false;
  }
  return data === true;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
