import type { Metadata } from "next";
import Link from "next/link";
import { AccountForm } from "@/components/app/account-form";
import { VaultPrivacyPanel } from "@/components/app/vault-privacy-panel";
import { Logo } from "@/components/marketing/shared";
import { sanitizeNextPath } from "@/lib/auth/next-path";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Guardar mi progreso · Vistoly",
};

async function currentUserId(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    return data?.claims?.sub ?? null;
  } catch {
    return null;
  }
}

export default async function CuentaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);
  const userId = await currentUserId();

  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea bg-papel">
        <div className="mx-auto flex h-16 w-full max-w-[440px] items-center justify-between px-5">
          <Logo />
          <Link href="/escaner" className="text-[14px] font-medium text-petroleo">
            Volver al diagnóstico
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[440px] px-5 py-10">
        {userId ? (
          <>
            <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">Tu cuenta</h1>
            <p className="mt-3 max-w-[42ch] text-[17px] leading-relaxed text-tinta-2">
              Revisa tu bóveda, descarga tus datos o elimina la cuenta cuando lo decidas.
            </p>
            <VaultPrivacyPanel />
          </>
        ) : (
          <>
            <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">
              Guarda tu progreso
            </h1>
            <p className="mt-3 max-w-[42ch] text-[17px] leading-relaxed text-tinta-2">
              Crea tu cuenta con el correo o con Google. Tus respuestas siguen en este teléfono y quedan
              ligadas a la misma sesión.
            </p>
            <div className="mt-8">
              <AccountForm errorCode={params.error ?? null} nextPath={nextPath} />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
