import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckoutPanel } from "@/components/app/checkout-panel";
import { Logo } from "@/components/marketing/shared";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Checkout · Vistoly",
};

export default async function CheckoutPage() {
  await redirectUnlessPermanentAccount("/checkout");
  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea">
        <div className="mx-auto flex h-16 w-full max-w-[1040px] items-center justify-between px-5">
          <Logo />
          <Link href="/expediente/revision" className="inline-flex min-h-[48px] items-center text-[16px] font-medium text-petroleo underline underline-offset-4">
            Volver al expediente
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[1040px] px-5 py-8 md:py-12">
        <Suspense fallback={<p className="text-[16px] text-tinta-2">Cargando el checkout…</p>}>
          <CheckoutPanel />
        </Suspense>
      </div>
    </main>
  );
}
