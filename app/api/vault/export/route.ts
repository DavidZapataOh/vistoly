import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { exportSubjectData } from "@/lib/vault/export-data";
import { requireUserId } from "@/lib/vault/session";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    const data = await exportSubjectData(admin, session.userId);
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="vistoly-datos.json"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudieron exportar los datos", { route: "vault/export" });
  }
}
