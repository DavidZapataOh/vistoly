import type { Metadata } from "next";
import { ExpedienteHub } from "@/components/app/expediente-hub";

export const metadata: Metadata = {
  title: "Expediente · Vistoly",
};

export default function ExpedientePage() {
  return <ExpedienteHub />;
}
