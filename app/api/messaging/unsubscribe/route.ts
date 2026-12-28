import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { recordMarketingUnsubscribe } from "@/lib/messaging/consent";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";

export async function POST() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    await recordMarketingUnsubscribe(admin, session.userId);
    await admin.from("message_log").insert({
      user_id: session.userId,
      channel: "email",
      category: "marketing",
      template_key: "unsubscribe",
      status: "unsubscribed",
    });
    return NextResponse.json({ unsubscribed: true });
  } catch (error) {
    return capturedRouteError(error, "No se pudo registrar la baja", { route: "messaging/unsubscribe" });
  }
}
