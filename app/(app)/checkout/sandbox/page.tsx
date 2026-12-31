import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SandboxCheckoutPanel } from "@/components/app/sandbox-checkout-panel";
import { Logo } from "@/components/marketing/shared";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Pago sandbox · Vistoly",
};

export default async function SandboxCheckoutPage() {
  await redirectUnlessPermanentAccount("/checkout/sandbox");
  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between px-5">
          <Logo />
          <Link href="/checkout" className="inline-flex min-h-[48px] items-center text-[14px] font-medium text-petroleo underline underline-offset-4">
            Volver al checkout
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[720px] px-5 py-8">
        <Suspense fallback={<p className="text-[15px] text-tinta-2">Cargando el pago sandbox…</p>}>
          <SandboxCheckoutPanel />
        </Suspense>
      </div>
    </main>
  );
}
