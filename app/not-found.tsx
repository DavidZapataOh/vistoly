import type { Metadata } from "next";
import { StatusPage } from "@/components/app/status-page";

export const metadata: Metadata = {
  title: "Página no encontrada · Vistoly",
};

export default function NotFound() {
  return <StatusPage title="No encontramos esta página" detail="Puedes volver al inicio o empezar el diagnóstico gratis." />;
}
