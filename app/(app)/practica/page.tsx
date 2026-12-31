import type { Metadata } from "next";
import { Suspense } from "react";
import { PracticaApp } from "@/components/app/practica-app";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Práctica de entrevista · Vistoly",
};

export default async function PracticaPage() {
  await redirectUnlessPermanentAccount("/practica");
  return (
    <Suspense fallback={null}>
      <PracticaApp />
    </Suspense>
  );
}
