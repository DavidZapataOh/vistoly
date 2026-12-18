import type { Metadata } from "next";
import { ScannerApp } from "@/components/app/scanner-app";

export const metadata: Metadata = {
  title: "Diagnóstico gratis · Vistoly",
};

export default function EscanerPage() {
  return <ScannerApp />;
}
