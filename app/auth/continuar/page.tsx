import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthContinue } from "@/components/app/auth-continue";

export const metadata: Metadata = {
  title: "Guardando tu progreso · Vistoly",
};

export default function AuthContinuePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-papel px-5">
          <p className="text-[17px] text-tinta">Estamos guardando tu progreso…</p>
        </main>
      }
    >
      <AuthContinue />
    </Suspense>
  );
}
