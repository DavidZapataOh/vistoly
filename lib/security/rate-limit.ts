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
    // Sensitive routes fail closed when the limiter is missing or errors.
    // Public read-only pages do not call this function.
    return false;
  }
  return data === true;
}

export const RATE_LIMIT_UNAVAILABLE =
  "No pudimos verificar el límite de intentos. Espera un momento e inténtalo de nuevo.";

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
