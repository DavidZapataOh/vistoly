import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ExpedienteWizard } from "@/components/app/expediente-wizard";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";
import { isDs160ChapterId } from "@/lib/visa-engine/ds160/schema";

export const metadata: Metadata = {
  title: "Sección del expediente · Vistoly",
};

export default async function ExpedienteChapterPage({
  params,
}: {
  params: Promise<{ capitulo: string }>;
}) {
  const { capitulo } = await params;
  if (!isDs160ChapterId(capitulo)) notFound();
  await redirectUnlessPermanentAccount(`/expediente/${capitulo}`);
  return (
    <Suspense fallback={null}>
      <ExpedienteWizard chapterId={capitulo} />
    </Suspense>
  );
}
