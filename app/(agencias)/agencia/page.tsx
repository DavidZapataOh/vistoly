import type { Metadata } from "next";
import { AgencyPortal } from "@/components/agencias/agency-portal";

export const metadata: Metadata = {
  title: "Portal de agencias · Vistoly",
};

export default function AgenciaPage() {
  return <AgencyPortal />;
}
