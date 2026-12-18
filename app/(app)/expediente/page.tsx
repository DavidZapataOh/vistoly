import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpedienteHub } from "@/components/app/expediente-hub";

export const metadata: Metadata = {
  title: "Expediente · Vistoly",
};

export default function ExpedientePage() {
  return (
    <Suspense fallback={null}>
      <ExpedienteHub />
    </Suspense>
  );
}
