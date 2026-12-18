import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

type AdminClient = SupabaseClient<Database>;

export async function latestMarketingConsent(admin: AdminClient, userId: string) {
  const { data } = await admin
    .from("consent_logs")
    .select("purpose, granted, created_at, id")
    .eq("subject_id", userId)
    .eq("purpose", "marketing")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  return {
    hasMarketingConsent: data?.granted === true,
    isUnsubscribed: data?.granted === false,
  };
}

export async function recordMarketingUnsubscribe(admin: AdminClient, userId: string) {
  await admin.from("consent_logs").insert({
    subject_id: userId,
    purpose: "marketing",
    channel: "web",
    text_version: "2026-12-18.marketing.unsubscribe.v1",
    granted: false,
    hash: "pending",
  });
}
