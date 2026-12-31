"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type OutcomeCard = {
  travelerId: string;
  status: string;
  canReportOutcome: boolean;
  canStartSecondAttempt: boolean;
};

export function OutcomePanel() {
  const router = useRouter();
  const [cards, setCards] = useState<OutcomeCard[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const response = await fetch("/api/expediente/outcome");
    if (!response.ok) return;
    const payload = (await response.json()) as { travelers?: OutcomeCard[] };
    setCards(payload.travelers ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/expediente/outcome");
      if (!response.ok || cancelled) return;
      const payload = (await response.json()) as { travelers?: OutcomeCard[] };
      if (!cancelled) setCards(payload.travelers ?? []);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = cards.filter((card) => card.canReportOutcome || card.canStartSecondAttempt || card.status === "aprobada");
  if (visible.length === 0) return null;

  async function report(travelerId: string, outcome: "aprobada" | "negada_214b") {
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(`/api/expediente/${travelerId}/outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome }),
      });
      if (!response.ok) {
        setNote("Todavía no se puede registrar el resultado de esta solicitud.");
        return;
      }
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function startSecond(travelerId: string) {
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(`/api/expediente/${travelerId}/second-attempt`, { method: "POST" });
      if (!response.ok) {
        setNote("El segundo intento solo está disponible después de una negación 214(b).");
        return;
      }
      router.push(`/expediente?viajero=${encodeURIComponent(travelerId)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 rounded-[22px] border border-linea bg-blanco p-5">
      <h2 className="text-[24px] leading-tight tracking-[-0.03em]">Resultado de la entrevista</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-tinta-2">
        Cuando tengas la respuesta, márcala aquí. Si hay una negación 214(b), el siguiente intento no tiene costo de
        servicio. La tasa consular se paga otra vez, directo a la Embajada.
      </p>
      <div className="mt-5 grid gap-4">
        {visible.map((card) => (
          <div key={card.travelerId} className="rounded-[16px] border border-linea bg-papel p-4">
            {card.canReportOutcome ? (
              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[12px] bg-petroleo px-4 text-[15px] font-semibold text-papel"
                  onClick={() => void report(card.travelerId, "aprobada")}
                >
                  Aprobada
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[12px] border border-petroleo px-4 text-[15px] font-semibold text-petroleo"
                  onClick={() => void report(card.travelerId, "negada_214b")}
                >
                  Negada (214(b))
                </button>
              </div>
            ) : null}
            {card.status === "aprobada" ? (
              <p className="text-[15px] text-tinta">Registramos el resultado: aprobada.</p>
            ) : null}
            {card.canStartSecondAttempt ? (
              <button
                type="button"
                disabled={busy}
                className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-petroleo px-4 text-[15px] font-semibold text-papel"
                onClick={() => void startSecond(card.travelerId)}
              >
                Iniciar segundo intento gratis
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {note ? (
        <p role="status" className="mt-3 text-[15px] text-tinta-2">
          {note}
        </p>
      ) : null}
      <p className="mt-4 text-[14px] text-tinta-2">
        También puedes{" "}
        <Link href="/practica" className="inline-flex min-h-[48px] items-center font-medium text-petroleo underline underline-offset-4">
          practicar la entrevista
        </Link>
        .
      </p>
    </section>
  );
}
