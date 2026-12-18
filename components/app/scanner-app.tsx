"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScannerCard } from "@/components/app/scanner-card";
import { Thermometer } from "@/components/app/thermometer";
import { Logo } from "@/components/marketing/shared";
import { FLAG_CARD } from "@/lib/scan/labels";
import { ensureAnonymousSession } from "@/lib/scan/session";
import {
  draftSnapshot,
  grantPersonalConsent,
  subscribeDraft,
  writeDraft,
  type ScanDraft,
} from "@/lib/scan/storage";
import { PERSONAL_DATA_TEXT_VERSION } from "@/lib/vault/consent";
import { cardsForAnswers, evaluateThermometer } from "@/lib/visa-engine/thermometer";
import type { CoherenceFlag } from "@/lib/visa-engine/types";

async function persistIfAllowed(draft: ScanDraft) {
  if (draft.personalConsent !== true) return;
  try {
    await fetch("/api/scan/answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: draft.answers }),
    });
  } catch {
    // Local draft remains the source of truth if the server is unavailable.
  }
}

async function recordPersonalConsent(granted: boolean): Promise<boolean> {
  try {
    const response = await fetch("/api/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        purpose: "datos_personales",
        textVersion: PERSONAL_DATA_TEXT_VERSION,
        granted,
        channel: "web",
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function ScannerApp() {
  const router = useRouter();
  const snapshot = useSyncExternalStore(
    subscribeDraft,
    () => draftSnapshot(window.localStorage),
    () => draftSnapshot(null),
  );
  const draft = JSON.parse(snapshot) as ScanDraft;
  const [clarifyId, setClarifyId] = useState<string | null>(null);

  useEffect(() => {
    void ensureAnonymousSession();
  }, []);

  const cards = useMemo(() => cardsForAnswers(draft.answers), [draft.answers]);
  const result = useMemo(() => evaluateThermometer(draft.answers), [draft.answers]);
  const currentIndex = Math.max(
    0,
    cards.findIndex((card) => card.id === (draft.cardId ?? cards[0]?.id)),
  );
  const current = cards[currentIndex] ?? cards[0];
  const openFlags = result.flags.filter((flag) => flag.resolvedAt === null);
  const clarify = openFlags.find((flag) => flag.id === clarifyId) ?? null;

  function save(next: ScanDraft) {
    writeDraft(window.localStorage, next);
    void persistIfAllowed(next);
  }

  function answer(value: string) {
    if (!current) return;
    const answers = { ...draft.answers, [current.id]: value };
    const nextCards = cardsForAnswers(answers);
    const answeredIndex = nextCards.findIndex((card) => card.id === current.id);
    const upcoming = nextCards[answeredIndex + 1];
    const next: ScanDraft = {
      ...draft,
      answers,
      cardId: upcoming?.id ?? current.id,
    };
    save(next);
    if (!upcoming) router.push("/resultado");
  }

  function goBack() {
    if (currentIndex <= 0) return;
    save({ ...draft, cardId: cards[currentIndex - 1]?.id ?? null });
  }

  async function decideConsent(granted: boolean) {
    const next = granted ? grantPersonalConsent(draft) : { ...draft, personalConsent: false };
    writeDraft(window.localStorage, next);
    const recorded = await recordPersonalConsent(granted);
    if (recorded && granted) {
      void persistIfAllowed(next);
    }
  }

  function jumpToFlag(flag: CoherenceFlag) {
    const cardId = flag.ruleId ? FLAG_CARD[flag.ruleId] : null;
    if (cardId) save({ ...draft, cardId });
    setClarifyId(null);
  }

  if (!current) {
    return (
      <main className="min-h-dvh bg-papel px-5 py-10">
        <p className="text-[16px] text-tinta-2">Cargando tu diagnóstico…</p>
      </main>
    );
  }

  const progress = Math.round(((currentIndex + 1) / cards.length) * 100);

  return (
    <main className="min-h-dvh bg-papel">
      <header className="border-b border-linea">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between px-5">
          <Logo />
          <Link href="/cuenta?next=/escaner" className="text-[14px] font-medium text-petroleo">
            Guardar progreso
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[720px] px-5 py-6">
        <div className="mb-5">
          <div className="flex items-center justify-between text-[13px] text-tinta-2">
            <span>
              Pregunta {currentIndex + 1} de {cards.length}
            </span>
            <span>Diagnóstico gratis</span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-linea"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={cards.length}
            aria-valuenow={currentIndex + 1}
          >
            <div className="h-full bg-petroleo" style={{ width: `${progress}%` }} />
          </div>
        </div>

        {draft.personalConsent === null && Object.keys(draft.answers).length > 0 ? (
          <section className="mb-5 rounded-[16px] border border-linea bg-blanco p-4">
            <p className="text-[16px] font-semibold text-tinta">¿Quieres guardar tu avance en Vistoly?</p>
            <p className="mt-1 text-[15px] leading-snug text-tinta-2">
              Si eliges guardar, autorizas a Vistoly a conservar tus respuestas según nuestra{" "}
              <Link
                href="/privacidad"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-petroleo underline underline-offset-2"
              >
                Política de privacidad
              </Link>{" "}
              para que no pierdas tu diagnóstico. Si no, todo se calcula aquí y no guardamos nada en
              nuestros servidores.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => void decideConsent(true)}
                className="min-h-[48px] rounded-[12px] bg-petroleo px-4 text-[15px] font-semibold text-papel"
              >
                Sí, guardar mi avance
              </button>
              <button
                type="button"
                onClick={() => void decideConsent(false)}
                className="min-h-[48px] rounded-[12px] border border-linea bg-papel px-4 text-[15px] font-medium text-tinta"
              >
                No, continuar sin guardar
              </button>
            </div>
          </section>
        ) : null}

        {openFlags.length > 0 ? (
          <section
            role="status"
            className="mb-5 rounded-[16px] border border-alerta/30 bg-mango-100 p-4"
          >
            <p className="text-[15px] font-semibold text-tinta">Esto no cuadra</p>
            <p className="mt-1 text-[14px] leading-snug text-tinta">
              {openFlags[0]?.consulQuestionEs}
            </p>
            <button
              type="button"
              onClick={() => setClarifyId(openFlags[0]?.id ?? null)}
              className="mt-3 text-[14px] font-semibold text-petroleo underline underline-offset-4"
            >
              Dejarlo claro
            </button>
            {clarify ? (
              <div className="mt-3 border-t border-alerta/20 pt-3">
                <p className="text-[14px] text-tinta">{clarify.consulQuestionEs}</p>
                <p className="mt-1 text-[13px] text-tinta-2">Fuente: {clarify.citation}</p>
                <button
                  type="button"
                  onClick={() => jumpToFlag(clarify)}
                  className="mt-3 min-h-[44px] rounded-[10px] bg-petroleo px-4 text-[14px] font-semibold text-papel"
                >
                  Revisar esa respuesta
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        <ScannerCard
          card={current}
          value={draft.answers[current.id]}
          onSelect={answer}
        />

        <div className="mt-5">
          <Thermometer result={result} compact />
        </div>

        {currentIndex > 0 ? (
          <button
            type="button"
            onClick={goBack}
            className="mt-5 min-h-[48px] text-[15px] font-medium text-petroleo"
          >
            Volver a la pregunta anterior
          </button>
        ) : null}
      </div>
    </main>
  );
}
