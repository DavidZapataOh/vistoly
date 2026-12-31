import type { Metadata } from "next";
import { PassportApp } from "@/components/app/passport-app";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Pasaporte · Vistoly",
};

export default async function PasaportePage() {
  await redirectUnlessPermanentAccount("/pasaporte");
  return <PassportApp />;
}
