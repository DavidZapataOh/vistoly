import type { Metadata } from "next";
import { RadarApp } from "@/components/app/radar-app";

export const metadata: Metadata = {
  title: "Radar de citas · Vistoly",
};

export default function RadarPage() {
  return <RadarApp />;
}
