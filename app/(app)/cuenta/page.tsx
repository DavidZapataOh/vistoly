import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountForm } from "@/components/app/account-form";
import { StepRail } from "@/components/app/visual-kit";
import { OutcomePanel } from "@/components/app/outcome-panel";
import { VaultPrivacyPanel } from "@/components/app/vault-privacy-panel";
import { Logo } from "@/components/marketing/shared";
import { isAnonymousSession, isPermanentAccount, sessionUserId } from "@/lib/auth/account-session";
import { sanitizeNextPath } from "@/lib/auth/next-path";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export const metadata: Metadata = {
  title: "Guardar mi progreso · Vistoly",
};

async function loadAccountClaims() {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    return data?.claims ?? null;
  } catch {
    return null;
  }
}

async function loadPersonalConsent(userId: string): Promise<boolean> {
  try {
    return await hasPersonalDataConsent(createAdminClient(), userId);
  } catch {
    return false;
  }
}

async function anonymousHasVaultDocuments(userId: string): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { data: travelers, error: travelerError } = await admin
      .from("travelers")
      .select("id")
      .eq("owner_id", userId)
      .is("deleted_at", null);
    if (travelerError) return false;
    const travelerIds = (travelers ?? []).map((row) => row.id);
    if (travelerIds.length === 0) return false;
    const { data: documents, error: documentError } = await admin
      .from("vault_documents")
      .select("id")
      .in("traveler_id", travelerIds)
      .limit(1);
    if (documentError) return false;
    return (documents ?? []).length > 0;
  } catch {
    return false;
  }
}

function continuesJourney(nextPath: string): boolean {
  return (
    nextPath === "/expediente" ||
    nextPath.startsWith("/expediente/") ||
    nextPath === "/grupo" ||
    nextPath.startsWith("/grupo/") ||
    nextPath === "/pasaporte" ||
    nextPath.startsWith("/pasaporte?") ||
    nextPath === "/ds160" ||
    nextPath.startsWith("/ds160?") ||
    nextPath === "/practica" ||
    nextPath.startsWith("/practica?") ||
    nextPath === "/checkout" ||
    nextPath.startsWith("/checkout?")
  );
}

export default async function CuentaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);
  const claims = await loadAccountClaims();
  const permanent = isPermanentAccount(claims);
  const userId = sessionUserId(claims);
  const consented = userId ? await loadPersonalConsent(userId) : false;
  const journey = continuesJourney(nextPath);

  if (userId && consented && journey) {
    redirect(nextPath);
  }

  const showAnonymousVault =
    !permanent && isAnonymousSession(claims) && userId
      ? await anonymousHasVaultDocuments(userId)
      : false;
  const showAccountForm = !permanent || (journey && !consented);

  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea bg-papel">
        <div className="mx-auto flex h-16 w-full max-w-[440px] items-center justify-between px-5">
          <Logo />
          <Link href="/escaner" className="inline-flex min-h-[48px] items-center text-[14px] font-medium text-petroleo underline underline-offset-4">
            Volver al diagnóstico
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[440px] px-5 py-10">
        {showAccountForm ? (
          <>
            <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">
              {journey ? "Empieza tu trámite" : "Guarda tu progreso"}
            </h1>
            {journey ? (
              <StepRail
                current="cuenta"
                steps={[
                  { id: "cuenta", label: "Cuenta", icon: "account" },
                  { id: "expediente", label: "Expediente", icon: "folder" },
                  { id: "revision", label: "Revisión", icon: "review" },
                ]}
              />
            ) : (
              <p className="mt-3 text-[16px] text-tinta-2">Tus respuestas siguen en este teléfono.</p>
            )}
            <div className="mt-8">
              <AccountForm
                errorCode={params.error ?? null}
                nextPath={nextPath}
                hasSession={Boolean(userId)}
              />
            </div>
            {showAnonymousVault ? (
              <div className="mt-10">
                <VaultPrivacyPanel />
              </div>
            ) : null}
          </>
        ) : (
          <>
            <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">Tu cuenta</h1>
            <p className="mt-3 max-w-[42ch] text-[17px] leading-relaxed text-tinta-2">
              Revisa tu bóveda, descarga tus datos o elimina la cuenta cuando lo decidas.
            </p>
            <OutcomePanel />
            <VaultPrivacyPanel />
          </>
        )}
      </div>
    </main>
  );
}
