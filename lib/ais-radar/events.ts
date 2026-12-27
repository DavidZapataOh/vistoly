import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import type { RadarEventType } from "./types";

type AdminClient = SupabaseClient<Database>;

export async function appendRadarEvent(
  admin: AdminClient,
  subscriptionId: string,
  eventType: RadarEventType,
  payload: Record<string, unknown> = {},
): Promise<void> {
  await admin.from("radar_events").insert({
    subscription_id: subscriptionId,
    event_type: eventType,
    payload: payload as Json,
  });
}
