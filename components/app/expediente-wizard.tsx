"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { clientChapters, clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import type { Ds160Answers, Ds160AnswerValue, Ds160Field } from "@/lib/visa-engine/ds160/types";
import "@/app/(app)/expediente/expediente.css";

const MONO_FIELDS = new Set(["passportNumber", "birthDate", "passportIssueDate", "passportExpiryDate", "arrivalDate", "tripEndDate", "nationalId"]);

export function ExpedienteWizard({ chapterId }: { chapterId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const chapters = clientChapters();
  const chapterIndex = Math.max(0, chapters.findIndex((chapter) => chapter.id === chapterId));
  const chapter = chapters[chapterIndex] ?? chapters[0];
  const [answers, setAnswers] = useState<Ds160Answers>({});
  const [prefills, setPrefills] = useState<{ mrz: Ds160Answers; scanner: Ds160Answers }>({ mrz: {}, scanner: {} });
  const [step, setStep] = useState(0);
  const [travelerId, setTravelerId] = useState<string | null>(requestedViajero);
  const [canEdit, setCanEdit] = useState(true);
  const [autosave, setAutosave] = useState<"idle" | "saving" | "saved" | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const saveChain = useRef(Promise.resolve());

  const fields = clientFieldsForChapter(chapter.id, answers);
  const field = fields[Math.min(step, Math.max(fields.length - 1, 0))];
  const viajeroId = travelerId ?? requestedViajero;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const query = requestedViajero ? `?travelerId=${encodeURIComponent(requestedViajero)}` : "";
        const response = await fetch(`/api/expediente${query}`);
        if (response.status === 401) {
          if (!cancelled) setSessionNote("Inicia sesión para guardar tus respuestas. Puedes recorrer las preguntas mientras tanto.");
          return;
        }
        if (await redirectIfPersonalConsentRequired(response, "/expediente")) return;
        if (!response.ok) return;
        const data = (await response.json()) as {
          activeTravelerId: string | null;
          active: {
            canReadAnswers: boolean;
            answers: Ds160Answers | null;
            prefills: { mrz: Ds160Answers; scanner: Ds160Answers };
          } | null;
        };
        if (cancelled) return;
        setTravelerId(data.activeTravelerId);
        setCanEdit(data.active?.canReadAnswers !== false);
        setPrefills(data.active?.prefills ?? { mrz: {}, scanner: {} });
        setAnswers(data.active?.answers ?? {});
      } catch {
        if (!cancelled) setSessionNote("Inicia sesión para guardar tus respuestas. Puedes recorrer las preguntas mientras tanto.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [requestedViajero]);

  async function persist(patch: Ds160Answers) {
    if (!travelerId || !canEdit) return;
    setAutosave("saving");
    try {
      const response = await fetch(`/api/expediente/${travelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: patch }),
      });
      if (await redirectIfPersonalConsentRequired(response, "/expediente")) return;
      if (!response.ok) {
        setAutosave(null);
        return;
      }
      setAutosave("saved");
    } catch {
      setAutosave(null);
    }
  }

  function updateValue(id: string, value: Ds160AnswerValue) {
    const next = { ...answers, [id]: value };
    setAnswers(next);
    saveChain.current = saveChain.current.then(() => persist({ [id]: value }));
  }

  function goNext() {
    if (step < fields.length - 1) {
      setStep(step + 1);
      window.scrollTo(0, 0);
      return;
    }
    const nextChapter = chapters[chapterIndex + 1];
    router.push(nextChapter ? withViajero(`/expediente/${nextChapter.id}`, viajeroId) : withViajero("/expediente/revision", viajeroId));
  }

  function goBack() {
    if (step > 0) {
      setStep(step - 1);
      window.scrollTo(0, 0);
      return;
    }
    const previous = chapters[chapterIndex - 1];
    router.push(previous ? withViajero(`/expediente/${previous.id}`, viajeroId) : withViajero("/expediente", viajeroId));
  }

  const prefilled =
    field &&
    ((field.prefillFrom === "mrz" && prefills.mrz[field.id] !== undefined) ||
      (field.prefillFrom === "scanner" && prefills.scanner[field.id] !== undefined));

  if (!canEdit) {
    return (
      <ExpedienteShell badge={`Expediente · ${chapter.labelEs}`} progress={55} exitHref={withViajero("/expediente", viajeroId)}>
        <main className="ex-wrap-wide">
          <h1 className="ex-title">Este expediente es privado</h1>
          <p className="ex-subtitle">De otro adulto del grupo solo puedes ver el avance, no sus respuestas.</p>
          <Link href={withViajero("/expediente", viajeroId)} className="ex-btn-primary">
            Volver al expediente
          </Link>
        </main>
      </ExpedienteShell>
    );
  }

  return (
    <ExpedienteShell
      badge={`Expediente · ${chapter.labelEs}`}
      progress={55}
      autosave={autosave}
      exitHref={withViajero("/expediente", viajeroId)}
    >
      <main className="ex-wrap-wide">
        {sessionNote ? <p className="ex-session-note">{sessionNote}</p> : null}
        <div className="ex-wizard-grid">
          <aside className="ex-rail" aria-label="Secciones del expediente">
            <ol className="ex-rail-list">
              {chapters.map((item, index) => (
                <li key={item.id}>
                  <Link
                    href={withViajero(`/expediente/${item.id}`, viajeroId)}
                    className="ex-rail-item"
                    aria-current={item.id === chapter.id ? "step" : undefined}
                  >
                    <span className="ex-rail-dot">{index + 1}</span>
                    <span>{item.labelEs}</span>
                  </Link>
                </li>
              ))}
            </ol>
            <Link href={withViajero("/expediente", viajeroId)} className="ex-btn-back" style={{ marginTop: 14 }}>
              Volver al expediente
            </Link>
          </aside>

          <div className="ex-wizard-main">
            <p className="ex-wizard-mobile-progress">
              Sección {chapterIndex + 1} de {chapters.length}
            </p>
            <p className="ex-eyebrow">
              {chapter.labelEs} · Pregunta {Math.min(step + 1, fields.length)} de {fields.length}
            </p>
            <div className="ex-q-progress" aria-hidden="true">
              {fields.map((item, index) => (
                <span key={item.id} className={index <= step ? "on" : ""} />
              ))}
            </div>
            {field ? (
              <>
                <h1 className="ex-title">{field.labelEs}</h1>
                <p className="ex-subtitle">{field.helpEs}</p>
                {prefilled ? (
                  <p className="ex-prefill">
                    {field.prefillFrom === "mrz" ? "Tomado de tu pasaporte" : "Tomado de tu diagnóstico"}
                  </p>
                ) : null}
                <FieldControl field={field} value={answers[field.id]} onChange={(value) => updateValue(field.id, value)} />
                <details className="ex-consul-note">
                  <summary>¿Por qué pregunta esto un cónsul?</summary>
                  <p>{field.consulWhyEs}</p>
                </details>
              </>
            ) : (
              <h1 className="ex-title">{chapter.labelEs}</h1>
            )}

            <div className="ex-nav-actions">
              <button type="button" className="ex-btn-back" onClick={goBack}>
                Anterior
              </button>
              <button type="button" className="ex-btn-primary" onClick={goNext}>
                Continuar
              </button>
            </div>
            <p className="ex-privacy-note">Tus respuestas se guardan cifradas y puedes cambiarlas cuando quieras.</p>
          </div>
        </div>
      </main>
    </ExpedienteShell>
  );
}

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: Ds160Field;
  value: Ds160AnswerValue | undefined;
  onChange: (value: Ds160AnswerValue) => void;
}) {
  if (field.type === "select" || field.type === "yesno") {
    return (
      <div className="ex-option-list" role="group" aria-label={field.labelEs}>
        {(field.options ?? []).map((option) => (
          <button
            key={option.value}
            type="button"
            className="ex-option-row"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            <span>
              <span className="ex-option-title">{option.labelEs}</span>
              {option.descEs ? <span className="ex-option-desc">{option.descEs}</span> : null}
            </span>
            <span aria-hidden="true">{value === option.value ? "✓" : ""}</span>
          </button>
        ))}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <label className="ex-check">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{field.labelEs}</span>
      </label>
    );
  }

  if (field.type === "textarea") {
    return (
      <div className="ex-field">
        <label htmlFor={field.id}>{field.labelEs}</label>
        <textarea
          id={field.id}
          rows={4}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    );
  }

  const inputType = field.type === "date" ? "date" : field.type === "number" ? "number" : field.type === "email" ? "email" : "text";
  return (
    <div className="ex-field">
      <label htmlFor={field.id}>{field.labelEs}</label>
      <input
        id={field.id}
        className={MONO_FIELDS.has(field.id) || field.type === "date" || field.type === "number" ? "mono" : undefined}
        type={inputType}
        value={value === null || value === undefined ? "" : String(value)}
        onChange={(event) =>
          onChange(field.type === "number" ? (event.target.value === "" ? null : Number(event.target.value)) : event.target.value)
        }
      />
    </div>
  );
}
