import type { Metadata } from "next";
import { ResultApp } from "@/components/app/result-app";

export const metadata: Metadata = {
  title: "Tu diagnóstico B1/B2 · Vistoly",
};

export default function ResultadoPage() {
  return <ResultApp />;
}
