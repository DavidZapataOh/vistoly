import type { Metadata } from "next";
import { ScannerApp } from "@/components/app/scanner-app";

export const metadata: Metadata = {
  title: "Diagnóstico gratuito visa B1/B2 · Vistoly",
};

export default function EscanerPage() {
  return <ScannerApp />;
}
