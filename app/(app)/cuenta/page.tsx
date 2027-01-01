import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountForm } from "@/components/app/account-form";
import { SignOutButton } from "@/components/app/sign-out-button";
import { StepRail } from "@/components/app/visual-kit";
import { OutcomePanel } from "@/components/app/outcome-panel";
import { VaultPrivacyPanel } from "@/components/app/vault-privacy-panel";
import { Logo } from "@/components/marketing/shared";
import { isAnonymousSession, isPermanentAccount, maskEmail, sessionEmail, sessionUserId } from "@/lib/auth/account-session";
import { readE2eSession } from "@/lib/auth/e2e-session";
import { canEnterPaidJourney, continuesPaidJourney } from "@/lib/auth/journey";
import { ENTER_PATH, sanitizeNextPath } from "@/lib/auth/next-path";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";

export const metadata: Metadata = {
  title: "Guardar mi progreso · Vistoly",
};

async function loadAccountClaims() {
  const e2e = await readE2eSession();
  if (e2e) return e2e.claims;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    return data?.claims ?? null;
  } catch {
    return null;
  }
}

async function loadPersonalConsent(userId: string): Promise<boolean> {
  const e2e = await readE2eSession();
  if (e2e) return e2e.consented;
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

export default async function CuentaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);
  const claims = await loadAccountClaims();
  const permanent = isPermanentAccount(claims);
  const email = sessionEmail(claims);
  const userId = sessionUserId(claims);
  const consented = userId ? await loadPersonalConsent(userId) : false;
  const journey = continuesPaidJourney(nextPath);
  const entering = nextPath === ENTER_PATH;
  if (permanent && entering) redirect(ENTER_PATH);

  if (canEnterPaidJourney({ claims, consented, nextPath })) {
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
          <Link
            href={permanent ? "/expediente" : "/escaner"}
            className="inline-flex min-h-[48px] items-center text-[14px] font-medium text-petroleo underline underline-offset-4"
          >
            {permanent ? "Volver al expediente" : "Volver al diagnóstico"}
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[440px] px-5 py-10">
        {showAccountForm ? (
          <>
            <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">
              {entering ? "Entra a tu cuenta" : journey ? "Empieza tu trámite" : "Guarda tu progreso"}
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
            ) : null}
            <p className="mt-3 max-w-[42ch] text-[17px] leading-relaxed text-tinta-2">
              {entering
                ? "Usa el mismo correo de siempre y sigue donde ibas."
                : consented
                ? journey
                  ? "Tu autorización ya quedó registrada. Entra con el correo o con Google para abrir tu expediente."
                  : "Tu autorización ya quedó registrada. Entra con el correo o con Google para guardar tu progreso."
                : journey
                  ? "Autoriza a Vistoly a guardar tus datos y entra con el correo o con Google. El expediente pide una cuenta."
                  : "Crea tu cuenta con el correo o con Google. Tus respuestas siguen en este teléfono y quedan ligadas a la misma sesión."}
            </p>
            <div className="mt-8">
              <AccountForm
                errorCode={params.error ?? null}
                nextPath={params.next ?? ""}
                permanentAccount={permanent}
                consentGranted={consented}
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
            {email ? <p className="mt-3 text-[16px] text-tinta-2">{maskEmail(email)}</p> : null}
            <OutcomePanel />
            <VaultPrivacyPanel />
            <SignOutButton />
          </>
        )}
      </div>
    </main>
  );
}
