import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { requestWithdrawal } from "@/lib/payments/checkout-state";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserId } from "@/lib/vault/session";

export async function POST() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    const result = await requestWithdrawal(admin, session.userId);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, reason: "reason" in result ? result.reason : undefined },
        { status: result.status },
      );
    }
    return NextResponse.json({ status: result.status, orderId: result.orderId });
  } catch (error) {
    return capturedRouteError(error, "No se pudo registrar el retracto", { route: "checkout/withdrawal" });
  }
}
