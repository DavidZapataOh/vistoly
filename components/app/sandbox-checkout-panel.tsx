"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

export function SandboxCheckoutPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const orderId = params.get("order") ?? "";
  const reference = params.get("ref") ?? "";
  const [status, setStatus] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  async function simulatePaid() {
    setPaying(true);
    setStatus(null);
    try {
      const response = await fetch("/api/checkout/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, reference }),
      });
      if (!response.ok) {
        setStatus("No pudimos simular el pago sandbox. Vuelve al checkout e inténtalo de nuevo.");
        return;
      }
      const payload = (await response.json()) as { redirectTo?: string };
      router.push(payload.redirectTo || "/ds160");
    } catch {
      setStatus("La simulación sandbox no está disponible en este entorno.");
    } finally {
      setPaying(false);
    }
  }

  return (
    <section className="rounded-[22px] border border-linea bg-blanco p-5 md:p-7">
      <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em]">Pago sandbox de Bold</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-tinta-2">
        Este entorno no tiene llaves reales de Bold. Puedes simular un pago aprobado para continuar
        con el DS-160. El monto siempre lo calcula el servidor.
      </p>
      {status ? (
        <p role="status" className="mt-4 text-[15px] text-tinta-2">
          {status}
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => void simulatePaid()}
        disabled={paying || !orderId || !reference}
        className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel disabled:opacity-50"
      >
        {paying ? "Confirmando el pago…" : "Simular pago aprobado"}
      </button>
    </section>
  );
}
