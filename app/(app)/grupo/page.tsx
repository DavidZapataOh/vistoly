import type { Metadata } from "next";
import { GrupoApp } from "@/components/app/grupo-app";

export const metadata: Metadata = {
  title: "Grupo familiar · Vistoly",
};

export default function GrupoPage() {
  return <GrupoApp />;
}
