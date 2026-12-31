import type { Metadata } from "next";
import { GrupoApp } from "@/components/app/grupo-app";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Grupo familiar · Vistoly",
};

export default async function GrupoPage() {
  await redirectUnlessPermanentAccount("/grupo");
  return <GrupoApp />;
}
