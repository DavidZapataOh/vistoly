import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { consumeRateLimit } from "@/lib/security/rate-limit";

type AdminClient = SupabaseClient<Database>;

/** Official Resend default: 10 requests/second per team, shared across API keys. */
export const RESEND_OFFICIAL_REQUESTS_PER_SECOND = 10;
/** Stay one request under the official team limit so notify traffic still fits. */
export const RESEND_DEFAULT_REQUESTS_PER_SECOND = 8;
export const RESEND_BATCH_SIZE = 100;

/** Official WhatsApp Cloud API default throughput per business phone number. */
export const WHATSAPP_OFFICIAL_MESSAGES_PER_SECOND = 80;
export const WHATSAPP_DEFAULT_MESSAGES_PER_SECOND = 80;
/** Official pair limit: 1 message every 6 seconds to the same user. */
export const WHATSAPP_PAIR_WINDOW_SECONDS = 6;

function boundedInt(raw: string | undefined, fallback: number, max: number): number {
  const parsed = Number(raw ?? fallback);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(max, Math.floor(parsed));
}

export function resendRequestsPerSecond(): number {
  return boundedInt(
    process.env.RESEND_MAX_REQUESTS_PER_SECOND,
    RESEND_DEFAULT_REQUESTS_PER_SECOND,
    RESEND_OFFICIAL_REQUESTS_PER_SECOND,
  );
}

export function whatsappMessagesPerSecond(): number {
  return boundedInt(
    process.env.WHATSAPP_MAX_PER_SECOND,
    WHATSAPP_DEFAULT_MESSAGES_PER_SECOND,
    WHATSAPP_OFFICIAL_MESSAGES_PER_SECOND,
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function remainingMs(deadlineMs?: number): number {
  if (!deadlineMs) return Number.POSITIVE_INFINITY;
  return deadlineMs - Date.now();
}

export async function waitForResendRequest(admin: AdminClient, deadlineMs?: number): Promise<boolean> {
  const limit = resendRequestsPerSecond();
  while (remainingMs(deadlineMs) > 250) {
    const allowed = await consumeRateLimit(admin, "provider:resend:requests", limit, 1);
    if (allowed) return true;
    await sleep(40);
  }
  return false;
}

export async function waitForWhatsAppSlot(
  admin: AdminClient,
  recipient: string,
  deadlineMs?: number,
): Promise<boolean> {
  const throughput = whatsappMessagesPerSecond();
  const pairKey = `provider:whatsapp:pair:${recipient}`;
  while (remainingMs(deadlineMs) > 250) {
    const underThroughput = await consumeRateLimit(admin, "provider:whatsapp:messages", throughput, 1);
    if (!underThroughput) {
      await sleep(40);
      continue;
    }
    const underPair = await consumeRateLimit(admin, pairKey, 1, WHATSAPP_PAIR_WINDOW_SECONDS);
    if (underPair) return true;
    await sleep(200);
  }
  return false;
}
