import type { Metadata } from "next";
import { Suspense } from "react";
import { PracticaApp } from "@/components/app/practica-app";

export const metadata: Metadata = {
  title: "Práctica de entrevista · Vistoly",
};

export default function PracticaPage() {
  return (
    <Suspense fallback={null}>
      <PracticaApp />
    </Suspense>
  );
}
