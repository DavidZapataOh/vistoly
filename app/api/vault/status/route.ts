import { capturedRouteError } from "@/lib/observability/route-error";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasCurrentSensitiveConsent } from "@/lib/vault/sensitive-consent";
import { requireUserId } from "@/lib/vault/session";

export async function GET() {
  try {
    const session = await requireUserId();
    if (!session.ok) return session.response;

    const admin = createAdminClient();
    const sensitiveConsent = await hasCurrentSensitiveConsent(admin, session.userId);
    const { data: travelers } = await admin
      .from("travelers")
      .select("id, keep_vault, deleted_at")
      .eq("owner_id", session.userId)
      .is("deleted_at", null);

    const owned = travelers ?? [];
    const travelerIds = owned.map((row) => row.id);
    const documents = [];
    if (travelerIds.length > 0) {
      const { data } = await admin
        .from("vault_documents")
        .select("kind, expires_at, traveler_id")
        .in("traveler_id", travelerIds);
      for (const row of data ?? []) {
        documents.push({
          kind: row.kind,
          expiresAt: row.expires_at,
        });
      }
    }

    return NextResponse.json({
      sensitiveConsent,
      keepVault: owned.some((row) => row.keep_vault),
      documents,
    });
  } catch (error) {
    return capturedRouteError(error, "No se pudo leer el estado de la bóveda", { route: "vault/status" });
  }
}
