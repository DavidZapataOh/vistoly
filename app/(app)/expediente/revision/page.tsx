import type { Metadata } from "next";
import { ExpedienteReview } from "@/components/app/expediente-review";

export const metadata: Metadata = {
  title: "Revisión del expediente · Vistoly",
};

export default function ExpedienteRevisionPage() {
  return <ExpedienteReview />;
}
