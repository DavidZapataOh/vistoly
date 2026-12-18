"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { Thermometer } from "@/components/app/thermometer";
import { Logo } from "@/components/marketing/shared";
import { draftSnapshot, subscribeDraft, type ScanDraft } from "@/lib/scan/storage";
import { evaluateThermometer } from "@/lib/visa-engine/thermometer";

export default function ResultadoPage() {
  const snapshot = useSyncExternalStore(
    subscribeDraft,
    () => draftSnapshot(window.localStorage),
    () => draftSnapshot(null),
  );
  const answers = (JSON.parse(snapshot) as ScanDraft).answers;
  const result = useMemo(() => evaluateThermometer(answers), [answers]);
  const openFlags = result.flags.filter((flag) => flag.resolvedAt === null);

  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between px-5">
          <Logo />
          <Link href="/escaner" className="text-[14px] font-medium text-petroleo">
            Revisar respuestas
          </Link>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[720px] px-5 py-8">
        <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">
          Así se lee tu historia
        </h1>
        <p className="mt-3 max-w-[42ch] text-[17px] leading-relaxed text-tinta-2">
          El Termómetro usa palabras, no puntajes. Te muestra qué conviene dejar claro antes de la
          entrevista.
        </p>

        <div className="mt-6">
          <Thermometer result={result} />
        </div>

        <section className="mt-6 rounded-[22px] border border-linea bg-blanco p-5">
          <h2 className="text-[20px] tracking-[-0.02em]">Qué conviene dejar claro</h2>
          {openFlags.length === 0 ? (
            <p className="mt-3 text-[16px] leading-relaxed text-tinta-2">
              No hay contradicciones abiertas entre las respuestas de este diagnóstico.
            </p>
          ) : (
            <ul className="mt-4 grid gap-4">
              {openFlags.map((flag) => (
                <li key={flag.id} className="border-t border-linea pt-4">
                  <p className="text-[16px] font-semibold text-tinta">{flag.consulQuestionEs}</p>
                  <p className="mt-1 text-[14px] text-tinta-2">Fuente: {flag.citation}</p>
                  <Link
                    href="/escaner"
                    className="mt-2 inline-flex text-[14px] font-semibold text-petroleo underline underline-offset-4"
                  >
                    Dejarlo claro
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-8 grid gap-3">
          <Link
            href="/checkout"
            className="inline-flex min-h-[52px] items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel"
          >
            Continuar con el plan
          </Link>
          <Link
            href="/cuenta?next=/resultado"
            className="inline-flex min-h-[52px] items-center justify-center rounded-[12px] border border-linea bg-blanco px-5 text-[16px] font-semibold text-tinta"
          >
            Guardar mi diagnóstico
          </Link>
        </div>
      </div>
    </main>
  );
}
