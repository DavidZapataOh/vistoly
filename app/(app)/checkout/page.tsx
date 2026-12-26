import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckoutPanel } from "@/components/app/checkout-panel";
import { Logo } from "@/components/marketing/shared";

export const metadata: Metadata = {
  title: "Checkout · Vistoly",
};

export default function CheckoutPage() {
  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between px-5">
          <Logo />
          <Link href="/resultado" className="text-[14px] font-medium text-petroleo">
            Volver al resultado
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[720px] px-5 py-8">
        <Suspense fallback={<p className="text-[15px] text-tinta-2">Cargando el checkout…</p>}>
          <CheckoutPanel />
        </Suspense>
      </div>
    </main>
  );
}
