import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpedienteHub } from "@/components/app/expediente-hub";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Expediente · Vistoly",
};

export default async function ExpedientePage() {
  await redirectUnlessPermanentAccount("/expediente");
  return (
    <Suspense fallback={null}>
      <ExpedienteHub />
    </Suspense>
  );
}
