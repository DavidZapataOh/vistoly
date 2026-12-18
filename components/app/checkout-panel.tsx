"use client";

import { useEffect, useState } from "react";
import { quoteFromPeopleCount } from "@/lib/payments/pricing";
import type { PriceQuote } from "@/lib/payments/types";

function formatCop(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
}

export function CheckoutPanel() {
  const fallback = quoteFromPeopleCount({ groupId: "local", people: 1 });
  const [quote, setQuote] = useState<PriceQuote>(fallback);
  const [status, setStatus] = useState<string | null>(null);
  const [sandboxReady, setSandboxReady] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "ds160" }),
        });
        if (!response.ok) {
          setStatus("Puedes revisar el desglose. El pago sandbox se activa cuando haya sesión y llaves de Wompi.");
          return;
        }
        const payload = (await response.json()) as {
          quote?: PriceQuote;
          sandboxReady?: boolean;
        };
        if (payload.quote) setQuote(payload.quote);
        setSandboxReady(Boolean(payload.sandboxReady));
        if (!payload.sandboxReady) {
          setStatus("El checkout queda listo en sandbox cuando estén las llaves de Wompi. El monto siempre lo calcula el servidor.");
        }
      } catch {
        setStatus("Puedes revisar el desglose. El pago en línea no está disponible en este entorno.");
      }
    })();
  }, []);

  return (
    <section className="rounded-[22px] border border-linea bg-blanco p-5 md:p-7">
      <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em]">Tu pago a Vistoly</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-tinta-2">
        El servicio se cobra por grupo. La tasa consular se paga aparte, directo a la Embajada.
      </p>

      <dl className="mt-6 grid gap-3">
        {quote.lines
          .filter((line) => line.key !== "tasa_consular" && line.key !== "radar")
          .map((line) => (
            <div key={line.key + line.label} className="flex items-baseline justify-between gap-4 border-t border-linea pt-3">
              <dt className="text-[15px] text-tinta">{line.label}</dt>
              <dd className="font-mono text-[15px] tnum">{formatCop(line.amountCop ?? 0)}</dd>
            </div>
          ))}
      </dl>

      <div className="mt-6 flex items-end justify-between gap-4 border-t-2 border-tinta pt-4">
        <span className="text-[15px] text-tinta-2">Total a Vistoly</span>
        <span className="display text-[36px] leading-none tracking-[-0.03em] tnum">
          {formatCop(quote.serviceTotalCop)}
        </span>
      </div>

      <p className="mt-5 rounded-[14px] bg-mango-100 px-4 py-3 text-[15px] leading-snug text-tinta">
        Adelantar cita: {formatCop(quote.radarFeeCop)} por grupo, solo si se confirma una cita más
        cercana. No se cobra ahora.
      </p>

      <p className="mt-4 border-y border-linea py-4 text-[15px] leading-relaxed">
        Tasa consular: <b className="font-mono font-medium tnum">USD {quote.consularFeeUsd}</b> (USD
        185 × {quote.people}). La pagas tú, directo en el portal oficial. Nunca pasa por nosotros.
      </p>

      {status ? <p className="mt-4 text-[15px] text-tinta-2">{status}</p> : null}

      <button
        type="button"
        disabled={!sandboxReady}
        className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel disabled:opacity-50"
      >
        {sandboxReady ? "Pagar con Wompi" : "Sandbox pendiente de llaves"}
      </button>
    </section>
  );
}
