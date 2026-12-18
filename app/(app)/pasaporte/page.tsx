import type { Metadata } from "next";
import { PassportApp } from "@/components/app/passport-app";

export const metadata: Metadata = {
  title: "Pasaporte · Vistoly",
};

export default function PasaportePage() {
  return <PassportApp />;
}
