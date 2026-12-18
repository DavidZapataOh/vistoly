import type { Metadata } from "next";
import { Suspense } from "react";
import { Ds160Copilot } from "@/components/app/ds160-copilot";

export const metadata: Metadata = {
  title: "Copiloto DS-160 · Vistoly",
};

export default function Ds160Page() {
  return (
    <Suspense fallback={null}>
      <Ds160Copilot />
    </Suspense>
  );
}
