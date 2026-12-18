import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Diagnóstico gratis · Vistoly",
};

export default function EscanerPage() {
  return (
    <main className="min-h-dvh bg-papel px-5 py-10">
      <h1 className="text-[32px] tracking-[-0.03em]">Diagnóstico gratis</h1>
      <p className="mt-3 text-[17px] text-tinta-2">Responde en español. Empiezas sin crear una cuenta.</p>
    </main>
  );
}
