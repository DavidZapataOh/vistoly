import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpedienteReview } from "@/components/app/expediente-review";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Revisión del expediente · Vistoly",
};

export default async function ExpedienteRevisionPage() {
  await redirectUnlessPermanentAccount("/expediente/revision");
  return (
    <Suspense fallback={null}>
      <ExpedienteReview />
    </Suspense>
  );
}
