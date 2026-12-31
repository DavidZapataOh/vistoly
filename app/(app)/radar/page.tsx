import type { Metadata } from "next";
import { RadarApp } from "@/components/app/radar-app";
import { redirectUnlessPermanentAccount } from "@/lib/auth/require-permanent-page";

export const metadata: Metadata = {
  title: "Radar de citas · Vistoly",
};

export default async function RadarPage() {
  await redirectUnlessPermanentAccount("/radar");
  return <RadarApp />;
}
