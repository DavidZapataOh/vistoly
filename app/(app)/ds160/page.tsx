import type { Metadata } from "next";
import { Suspense } from "react";
import { Ds160Copilot } from "@/components/app/ds160-copilot";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Guía para el DS-160 · Vistoly",
};

export default async function Ds160Page() {
  await redirectUnlessPermanentAccount("/ds160");
  return (
    <Suspense fallback={null}>
      <Ds160Copilot />
    </Suspense>
  );
}
