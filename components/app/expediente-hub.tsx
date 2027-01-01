"use client";

import { savesSettled } from "@/lib/expediente/save-queue";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { VkIcon, chapterIcon } from "@/components/app/visual-kit";
import { clientChapters, clientProgress } from "@/lib/expediente/client-schema";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import "@/app/(app)/expediente/expediente.css";

type TravelerCard = {
  travelerId: string;
  role: string;
  roleLabel: string;
  isMinor: boolean;
  canReadAnswers: boolean;
  status: string;
  progress: { chapters_done: number; chapters_total: number };
  name: string;
  short: string;
  initials: string;
};

type HubState = {
  travelers: TravelerCard[];
  activeTravelerId: string | null;
  active: {
    travelerId: string;
    status: string;
    canReadAnswers: boolean;
    answers: Ds160Answers | null;
    progress: { chapters_done: number; chapters_total: number; chapters: Record<string, { done: number; total: number }> };
    flags: Array<{ id: string; titleEs: string }>;
  } | null;
};

const NEXT_STEP_LABEL: Record<string, string> = {
  "pasaporte-personal": "Pasaporte",
  "direccion-contacto": "Dirección",
  "plan-viaje": "Plan de viaje",
  acompanantes: "Acompañantes",
  "viajes-anteriores": "Viajes anteriores",
  "contacto-eeuu": "Contacto en EE. UU.",
  familia: "Familia",
  "trabajo-estudios": "Trabajo y estudios",
  antecedentes: "Últimas preguntas",
  foto: "Foto",
};

function nextStepLabel(chapterId: string, fallback: string) {
  return NEXT_STEP_LABEL[chapterId] ?? fallback;
}

function groupCardName(person: { role: string; name: string; roleLabel: string }) {
  if (person.role === "titular" && (!person.name.trim() || person.name === person.roleLabel)) return "Tú";
  return person.name;
}

export function ExpedienteHub() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const chapters = clientChapters();
  const [hub, setHub] = useState<HubState | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(requestedViajero);

  useEffect(() => {
    let cancelled = false;
    async function load(travelerId?: string | null) {
      try {
        const query = travelerId ? `?travelerId=${encodeURIComponent(travelerId)}` : "";
        await savesSettled();
        const response = await fetch(`/api/expediente${query}`);
        if (response.status === 401) {
          if (!cancelled) setSessionNote("Inicia sesión para guardar tu expediente. Puedes recorrer las secciones mientras tanto.");
          return;
        }
        if (await redirectIfPersonalConsentRequired(response, "/expediente")) return;
        if (!response.ok) {
          if (!cancelled) setLoadFailed(true);
          return;
        }
        const data = (await response.json()) as HubState;
        if (!cancelled) {
          setHub(data);
          setActiveId(data.activeTravelerId);
          setLoadFailed(false);
        }
      } catch {
        if (!cancelled) setLoadFailed(true);
      }
    }
    void load(activeId ?? requestedViajero);
    return () => {
      cancelled = true;
    };
  }, [activeId, requestedViajero, reloadKey]);

  const travelers = hub?.travelers ?? [
    {
      travelerId: "local",
      role: "titular",
      roleLabel: "Titular",
      isMinor: false,
      canReadAnswers: true,
      status: "expediente",
      progress: { chapters_done: 0, chapters_total: 10 },
      name: "Titular",
      short: "Titular",
      initials: "TI",
    },
  ];
  const active = hub?.travelers.find((item) => item.travelerId === activeId) ?? travelers[0];
  const canEdit = active?.canReadAnswers !== false;
  const answers = canEdit ? (hub?.active?.answers ?? {}) : {};
  const progress = hub?.active?.progress ?? clientProgress(answers);
  const flags = canEdit ? (hub?.active?.flags ?? []) : [];
  const viajeroId = active?.travelerId && active.travelerId !== "local" ? active.travelerId : requestedViajero;
  const nextChapter = useMemo(() => {
    return (
      chapters.find((chapter) => {
        const count = progress.chapters[chapter.id];
        return !count || count.done < count.total;
      }) ?? null
    );
  }, [chapters, progress]);

  const done = progress.chapters_done;
  const total = progress.chapters_total || 10;
  const dash = 263.9 * (1 - done / total);

  function selectTraveler(travelerId: string) {
    setActiveId(travelerId);
    router.replace(withViajero("/expediente", travelerId));
  }

  return (
    <ExpedienteShell
      badge="Expediente"
      progress={Math.round((done / total) * 100)}
      exitHref="/cuenta"
    >
      <main className="ex-wrap-wide ex-hub">
        <div>
          <h1 className="ex-title">Tu expediente, por secciones</h1>
        </div>
        {sessionNote ? <p className="ex-session-note">{sessionNote}</p> : null}
        {loadFailed ? (
          <p className="ex-load-note" role="status">
            No se pudo actualizar el avance. Puedes seguir con las secciones.{" "}
            <button type="button" className="ex-load-retry" onClick={() => setReloadKey((value) => value + 1)}>
              Reintentar
            </button>
          </p>
        ) : null}

        {travelers.length > 1 ? (
          <div className="ex-people" role="group" aria-label="Personas del grupo">
            {travelers.map((person) => (
              <button
                key={person.travelerId}
                type="button"
                className="ex-person-chip"
                aria-pressed={person.travelerId === active?.travelerId}
                onClick={() => selectTraveler(person.travelerId)}
              >
                <span className="ex-avatar">{person.initials}</span>
                <span>
                  <span className="ex-person-name">{person.short}</span>
                  <span className="ex-person-role">{person.roleLabel}</span>
                </span>
              </button>
            ))}
            <Link href="/grupo" className="ex-person-add">
              Agregar persona
            </Link>
          </div>
        ) : null}

        <div className="ex-app-grid">
          <div>
            <div className="ex-panel ex-progress-card">
              <div className="ex-progress-summary">
                <div className="ex-ring" aria-hidden="true">
                  <svg viewBox="0 0 92 92">
                    <circle className="ex-ring-track" cx="46" cy="46" r="42" fill="none" strokeWidth="8" />
                    <circle
                      className="ex-ring-bar"
                      cx="46"
                      cy="46"
                      r="42"
                      fill="none"
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray="263.9"
                      strokeDashoffset={dash}
                    />
                  </svg>
                  <div className="ex-ring-inner">
                    <span className="ex-ring-num">{done}</span>
                    <span className="ex-ring-of">de {total}</span>
                  </div>
                </div>
                <div>
                  <h2 className="ex-progress-title">
                    {done} de {total} secciones
                  </h2>
                  {canEdit ? (
                    <p className="ex-progress-text">
                      {nextChapter ? `Sigue con ${nextStepLabel(nextChapter.id, nextChapter.labelEs)}.` : "Ya respondiste todo. Falta revisarlo."}
                    </p>
                  ) : (
                    <p className="ex-progress-text">
                      De esta persona solo ves el avance. Sus respuestas permanecen privadas.
                    </p>
                  )}
                </div>
              </div>
              {canEdit ? (
                <div className="ex-progress-actions">
                  <Link
                    href={withViajero(nextChapter ? `/expediente/${nextChapter.id}` : "/expediente/revision", viajeroId)}
                    className="ex-btn-primary ex-btn-continue"
                    aria-label={nextChapter ? `Continuar con ${nextChapter.labelEs}` : undefined}
                  >
                    {nextChapter ? "Continuar" : "Revisar mi expediente"}
                  </Link>
                  {nextChapter && flags.length > 0 ? (
                    <Link href={withViajero("/expediente/revision", viajeroId)} className="ex-review-quiet">
                      {flags.length} punto{flags.length === 1 ? "" : "s"} por revisar
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="ex-panel ex-chapters">
              {chapters.map((chapter) => {
                const count = progress.chapters[chapter.id] ?? { done: 0, total: 0 };
                const complete = Boolean(progress.chapters[chapter.id]) && count.done === count.total;
                const current = chapter.id === nextChapter?.id;
                const status = complete ? "done" : current ? "current" : "pending";
                const labels = { done: "Completo", current: "En curso", pending: "Pendiente", review: "Revisar" };
                const body = (
                  <>
                    <span className="ex-chapter-mark">
                      {complete ? <VkIcon name="check" size={18} /> : <VkIcon name={chapterIcon(chapter.id)} size={18} />}
                    </span>
                    <span className="ex-chapter-copy">
                      <span className="ex-chapter-title">{chapter.labelEs}</span>
                      <span className="ex-chapter-meta">
                        <span className="ex-chapter-count">
                          {count.done}/{count.total || "–"}
                        </span>
                        <span className="ex-chapter-bar" aria-hidden="true">
                          <span style={{ width: `${count.total ? Math.round((count.done / count.total) * 100) : 0}%` }} />
                        </span>
                        <span className={`ex-chapter-status ${status}`}>{labels[status]}</span>
                      </span>
                    </span>
                    <span className="ex-chapter-go" aria-hidden="true" />
                  </>
                );
                if (!canEdit) {
                  return (
                    <div key={chapter.id} className={`ex-chapter ${status}`}>
                      {body}
                    </div>
                  );
                }
                return (
                  <Link
                    key={chapter.id}
                    href={withViajero(`/expediente/${chapter.id}`, viajeroId)}
                    className={`ex-chapter ${status}`}
                  >
                    {body}
                  </Link>
                );
              })}
            </div>
          </div>

          <aside className="ex-side">
            <div className="ex-panel ex-side-card">
              <h2 className="ex-side-title">Tu grupo</h2>
              <ul className="ex-mini-people">
                {travelers.map((person) => (
                  <li key={person.travelerId}>
                    <span className="ex-avatar">{person.initials}</span>
                    <span>
                      <span className="ex-mini-name">{groupCardName(person)}</span>
                      <span className="ex-mini-role">{person.roleLabel}</span>
                    </span>
                    <span className="ex-mini-status">
                      {person.progress.chapters_done}/{person.progress.chapters_total}
                    </span>
                  </li>
                ))}
              </ul>
              <Link href="/grupo" className="ex-side-link">
                Administrar grupo
              </Link>
            </div>
            <div className="ex-panel ex-side-card">
              <h2 className="ex-side-title">Cómo funciona</h2>
              <ul className="ex-how">
                <li>
                  <VkIcon name="lock" size={18} />
                  <span>Cifrado</span>
                </li>
                <li>
                  <VkIcon name="review" size={18} />
                  <span>Coherencia</span>
                </li>
                <li>
                  <VkIcon name="stamp" size={18} />
                  <span>Tasa aparte</span>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </main>
    </ExpedienteShell>
  );
}
