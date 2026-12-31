"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Disclosure } from "@/components/app/disclosure";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { InterviewerMark, StateBlock } from "@/components/app/visual-kit";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import "@/app/(app)/practica/practica.css";

type PracticeCard = {
  id: string;
  promptEs: string;
  whyEs: string;
  cueEs: string;
};

type PracticePayload = {
  ready: boolean;
  reason?: string;
  travelerId: string | null;
  cards: PracticeCard[];
  sessionCount: number;
};

type Evaluation = {
  verdict: "Clara" | "Genera dudas";
  reasonEs: string;
  tipEs: string;
};

export function PracticaApp() {
  const searchParams = useSearchParams();
  const viajero = searchParams.get("viajero");
  const [payload, setPayload] = useState<PracticePayload | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [mode, setMode] = useState<"typed" | "silent">("typed");
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [completed, setCompleted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const query = viajero ? `?travelerId=${encodeURIComponent(viajero)}` : "";
        const response = await fetch(`/api/practica${query}`);
        if (response.status === 401) {
          if (!cancelled) {
            setSessionNote("Inicia sesión para practicar con las respuestas de tu expediente.");
            setPayload({ ready: false, travelerId: null, cards: [], sessionCount: 0 });
          }
          return;
        }
        if (await redirectIfPersonalConsentRequired(response, "/practica")) return;
        if (response.status === 403) {
          if (!cancelled) setSessionNote("No puedes practicar con las respuestas de otro adulto.");
          return;
        }
        if (!response.ok) {
          if (!cancelled) setSessionNote("Cuando tu expediente esté listo, aquí verás las tarjetas.");
          return;
        }
        const data = (await response.json()) as PracticePayload;
        if (!cancelled) setPayload(data);
      } catch {
        if (!cancelled) setSessionNote("Cuando tu cuenta esté lista, aquí verás la práctica.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [viajero]);

  const cards = payload?.cards ?? [];
  const card = cards[index] ?? null;
  const progress = cards.length === 0 ? 0 : Math.round(((completed ? cards.length : index) / cards.length) * 100);

  const travelerId = payload?.travelerId ?? viajero;

  async function evaluate() {
    if (!card) return;
    setBusy(true);
    try {
      const response = await fetch("/api/practica/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: card.id, answer, travelerId }),
      });
      if (!response.ok) return;
      setEvaluation((await response.json()) as Evaluation);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    try {
      await fetch("/api/practica/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardsCompleted: cards.length,
          mode,
          travelerId,
        }),
      });
      setCompleted(true);
    } finally {
      setBusy(false);
    }
  }

  function go(next: number) {
    setIndex(next);
    setAnswer("");
    setEvaluation(null);
    setRevealed(false);
  }

  // The filled button is always the next useful step: review or reveal first, then advance.
  const advanceClass = (mode === "typed" ? evaluation : revealed) ? "ex-btn-primary" : "ex-btn-back";

  const empty = !payload?.ready || cards.length === 0;

  const summary = useMemo(() => {
    if (!completed) return null;
    return `Terminaste ${cards.length} tarjetas en modo ${mode === "typed" ? "escrito" : "silencio"}.`;
  }, [cards.length, completed, mode]);

  return (
    <ExpedienteShell badge="Práctica" progress={progress} exitHref={withViajero("/expediente", viajero)}>
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Practica con tus propias respuestas</h1>

        {sessionNote ? <p className="ex-subtitle">{sessionNote}</p> : null}

        <div className="pr-modes" role="group" aria-label="Modo de práctica">
          <button
            type="button"
            className="pr-mode"
            aria-pressed={mode === "typed"}
            onClick={() => {
              setMode("typed");
              setEvaluation(null);
            }}
          >
            Responder por escrito
          </button>
          <button
            type="button"
            className="pr-mode"
            aria-pressed={mode === "silent"}
            onClick={() => {
              setMode("silent");
              setRevealed(false);
            }}
          >
            Practicar en silencio
          </button>
        </div>

        {empty ? (
          <StateBlock
            icon="chat"
            title="Primero completa tu expediente"
            line="Las preguntas salen de tu DS-160."
            action={
              <Link href={withViajero("/expediente", viajero)} className="ex-btn-primary">
                Ir al expediente
              </Link>
            }
          />
        ) : completed ? (
          <section className="pr-card">
            <h2>Sesión terminada</h2>
            <p className="pr-why">{summary}</p>
            <Link href="/cuenta" className="ex-btn-primary">
              Volver a tu cuenta
            </Link>
          </section>
        ) : card ? (
          <section className="pr-card">
            <p className="ex-wizard-mobile-progress">
              {index + 1} de {cards.length}
            </p>
            <div className="vk-interview">
              <InterviewerMark />
              <h2 className="vk-bubble">{card.promptEs}</h2>
            </div>
            <Disclosure summary="Por qué lo preguntan">{card.whyEs}</Disclosure>

            {mode === "typed" ? (
              <>
                <label htmlFor="practica-respuesta" className="ex-subtitle" style={{ marginBottom: 8 }}>
                  Escribe tu respuesta
                </label>
                <textarea
                  id="practica-respuesta"
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                />
                <div className="pr-nav">
                  <button
                    type="button"
                    className={evaluation ? "ex-btn-back" : "ex-btn-primary"}
                    disabled={busy}
                    onClick={() => void evaluate()}
                  >
                    Revisar respuesta
                  </button>
                </div>
                {evaluation ? (
                  <div className={`pr-verdict ${evaluation.verdict === "Clara" ? "clara" : "dudas"}`} role="status">
                    <strong>{evaluation.verdict}.</strong> {evaluation.reasonEs} {evaluation.tipEs}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {revealed ? (
                  <div className="pr-cue">
                    <strong>Dato de tu DS-160. </strong>
                    {card.cueEs}
                  </div>
                ) : (
                  <button type="button" className="ex-btn-primary" onClick={() => setRevealed(true)}>
                    Ver el dato de tu DS-160
                  </button>
                )}
              </>
            )}

            <div className="pr-nav">
              <button
                type="button"
                className="ex-btn-back"
                disabled={index === 0}
                onClick={() => go(index - 1)}
              >
                Anterior
              </button>
              {index < cards.length - 1 ? (
                <button type="button" className={advanceClass} onClick={() => go(index + 1)}>
                  Siguiente
                </button>
              ) : (
                <button type="button" className={advanceClass} disabled={busy} onClick={() => void finish()}>
                  Terminar práctica
                </button>
              )}
            </div>
          </section>
        ) : null}
      </main>
    </ExpedienteShell>
  );
}
