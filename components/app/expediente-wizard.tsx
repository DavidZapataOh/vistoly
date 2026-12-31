"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { Disclosure } from "@/components/app/disclosure";
import { COUNTRY_FIELD_IDS, CountryField } from "@/components/app/country-field";
import { PLACE_GROUPS, PlaceFields, placeGroupForField, type PlaceGroup } from "@/components/app/place-fields";
import { VkIcon } from "@/components/app/visual-kit";
import { clientChapters, clientFieldsForChapter, clientProgress, CLIENT_DS160_SCHEMA } from "@/lib/expediente/client-schema";
import { countsTowardProgress } from "@/lib/expediente/place-progress";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import { US_STATES } from "@/lib/geo/us-states";
import { DOES_NOT_APPLY, DO_NOT_KNOW, isValidAnswer, stepIssues } from "@/lib/visa-engine/answer-validation";
import type { Ds160Answers, Ds160AnswerValue, Ds160Field } from "@/lib/visa-engine/ds160/types";
import "@/app/(app)/expediente/expediente.css";

const MONO_FIELDS = new Set(["passportNumber", "birthDate", "passportIssueDate", "passportExpiryDate", "arrivalDate", "tripEndDate", "nationalId"]);

export function ExpedienteWizard({ chapterId }: { chapterId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const requestedQuestion = searchParams.get("pregunta");
  const chapters = clientChapters();
  const chapterIndex = Math.max(0, chapters.findIndex((chapter) => chapter.id === chapterId));
  const chapter = chapters[chapterIndex] ?? chapters[0];
  const [answers, setAnswers] = useState<Ds160Answers>({});
  const [prefills, setPrefills] = useState<{ mrz: Ds160Answers; scanner: Ds160Answers }>({ mrz: {}, scanner: {} });
  const [manualStep, setManualStep] = useState<number | null>(null);
  const [travelerId, setTravelerId] = useState<string | null>(requestedViajero);
  const [canEdit, setCanEdit] = useState(true);
  const [autosave, setAutosave] = useState<"idle" | "saving" | "saved" | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const saveChain = useRef(Promise.resolve());
  const saveSeq = useRef(0);

  const fields = clientFieldsForChapter(chapter.id, answers);
  const steps = wizardSteps(fields);
  const linkedStep = requestedQuestion
    ? steps.findIndex((item) => item.fields.some((itemField) => itemField.id === requestedQuestion))
    : -1;
  const step = manualStep ?? (linkedStep >= 0 ? linkedStep : 0);
  const setStep = setManualStep;
  const current = steps[Math.min(step, Math.max(steps.length - 1, 0))];
  const field = current?.kind === "field" ? current.field : undefined;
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
    if (!travelerId || !canEdit) return null;
    const seq = ++saveSeq.current;
    setAutosave("saving");
    try {
      const response = await fetch(`/api/expediente/${travelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: patch }),
      });
      if (await redirectIfPersonalConsentRequired(response, "/expediente")) return null;
      if (!response.ok) {
        if (seq === saveSeq.current) setAutosave(null);
        return null;
      }
      const payload = (await response.json()) as { missing?: Array<{ id: string }> };
      if (seq === saveSeq.current) setAutosave("saved");
      return payload;
    } catch {
      if (seq === saveSeq.current) setAutosave(null);
      return null;
    }
  }

  function updateValue(id: string, value: Ds160AnswerValue) {
    updatePatch({ [id]: value });
  }

  function updatePatch(patch: Ds160Answers) {
    const next = { ...answers, ...patch };
    setAnswers(next);
    setErrors((currentErrors) => {
      const copy = { ...currentErrors };
      for (const id of Object.keys(patch)) delete copy[id];
      return copy;
    });
    saveChain.current = saveChain.current.then(async () => {
      await persist(patch);
    });
  }

  async function goNext() {
    const stepFields = current?.fields ?? [];
    const issues = stepIssues(stepFields, answers);
    if (issues.length > 0) {
      const nextErrors: Record<string, string> = {};
      for (const issue of issues) nextErrors[issue.id] = issue.message;
      setErrors(nextErrors);
      const first = document.getElementById(issues[0]!.id);
      first?.scrollIntoView({ block: "center" });
      first?.focus();
      return;
    }
    if (travelerId && canEdit) {
      await saveChain.current;
      const saved = await persist(answers);
      const missingIds = new Set((saved?.missing ?? []).map((item) => item.id));
      const serverIssues = stepFields.filter((item) => item.required && missingIds.has(item.id));
      if (saved && serverIssues.length > 0) {
        const nextErrors: Record<string, string> = {};
        for (const item of serverIssues) nextErrors[item.id] = "Completa este dato.";
        setErrors(nextErrors);
        document.getElementById(serverIssues[0]!.id)?.focus();
        return;
      }
    }
    setErrors({});
    if (step < steps.length - 1) {
      setStep(step + 1);
      window.scrollTo(0, 0);
      return;
    }
    const nextChapter = chapters[chapterIndex + 1];
    router.push(nextChapter ? withViajero(`/expediente/${nextChapter.id}`, viajeroId) : withViajero("/expediente/revision", viajeroId));
  }

  function goBack() {
    setErrors({});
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

  const answeredProgress = clientProgress(answers);
  const answeredRequired = Object.values(answeredProgress.chapters).reduce((sum, chapterCount) => sum + chapterCount.done, 0);
  const totalRequired = Object.values(answeredProgress.chapters).reduce((sum, chapterCount) => sum + chapterCount.total, 0);
  const chapterProgress = Math.round((answeredRequired / Math.max(totalRequired, 1)) * 100);

  if (!canEdit) {
    return (
      <ExpedienteShell badge={`Expediente · ${chapter.labelEs}`} progress={chapterProgress} exitHref={withViajero("/expediente", viajeroId)}>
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
      progress={chapterProgress}
      autosave={autosave}
      exitHref={withViajero("/expediente", viajeroId)}
      onExit={() => {
        void (async () => {
          await saveChain.current;
          if (travelerId && canEdit) await persist(answers);
          router.push("/cuenta");
        })();
      }}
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
              {chapter.labelEs} · {Math.min(step + 1, steps.length)}/{steps.length}
            </p>
            <div className="ex-q-progress" aria-hidden="true">
              {fields.map((item) => (
                <span key={item.id} className={countsTowardProgress(CLIENT_DS160_SCHEMA, item, answers) ? "on" : ""} />
              ))}
            </div>
            {current?.kind === "place" ? (
              <>
                <h1 className="ex-title">{current.group.titleEs}</h1>
                <PlaceFields
                  group={current.group}
                  fields={current.fields}
                  answers={answers}
                  errors={errors}
                  onPatch={updatePatch}
                />
                {current.group.id === "home" ? (
                  <div className="ex-mailing">
                    <label className="ex-check">
                      <input
                        type="checkbox"
                        checked={answers.mailingSame !== "no"}
                        onChange={(event) => updateValue("mailingSame", event.target.checked ? "yes" : "no")}
                      />
                      <span>Esta es también mi dirección de correspondencia</span>
                    </label>
                    {answers.mailingSame === "no" ? (
                      <PlaceFields
                        group={MAILING_GROUP}
                        fields={current.fields}
                        answers={answers}
                        errors={errors}
                        onPatch={updatePatch}
                      />
                    ) : null}
                  </div>
                ) : null}
                {current.fields[0]?.consulWhyEs ? (
                  <Disclosure summary="¿Por qué pregunta esto un cónsul?">{current.fields[0].consulWhyEs}</Disclosure>
                ) : null}
              </>
            ) : field ? (
              <>
                <h1 className="ex-title">{field.labelEs}</h1>
                {field.helpEs ? <Disclosure summary="Ayuda">{field.helpEs}</Disclosure> : null}
                {prefilled ? (
                  <p className="ex-prefill">
                    {field.prefillFrom === "mrz" ? "Tomado de tu pasaporte" : "Tomado de tu diagnóstico"}
                  </p>
                ) : null}
                <FieldControl
                  field={field}
                  value={answers[field.id]}
                  error={errors[field.id]}
                  onChange={(value) => updateValue(field.id, value)}
                />
                <Disclosure summary="¿Por qué pregunta esto un cónsul?">{field.consulWhyEs}</Disclosure>
              </>
            ) : (
              <h1 className="ex-title">{chapter.labelEs}</h1>
            )}

            <div className="ex-nav-actions">
              <button type="button" className="ex-btn-back" onClick={goBack}>
                Anterior
              </button>
              <button type="button" className="ex-btn-primary" onClick={() => void goNext()}>
                Continuar
              </button>
            </div>
            <p className="ex-privacy-note">Se guarda cifrado.</p>
          </div>
        </div>
      </main>
    </ExpedienteShell>
  );
}

const MAILING_GROUP = PLACE_GROUPS.find((group) => group.id === "mailing")!;

type WizardStep =
  | { kind: "field"; field: Ds160Field; fields: Ds160Field[] }
  | { kind: "place"; group: PlaceGroup; fields: Ds160Field[] };

function wizardSteps(fields: Ds160Field[]): WizardStep[] {
  const steps: WizardStep[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    const group = placeGroupForField(field.id);
    if (!group) {
      steps.push({ kind: "field", field, fields: [field] });
      continue;
    }
    // The mailing address opens inside the home address step, only when it is different.
    if (group.id === "mailing") {
      steps.find((item) => item.kind === "place" && item.group.id === "home")?.fields.push(field);
      continue;
    }
    if (seen.has(group.id)) continue;
    seen.add(group.id);
    steps.push({
      kind: "place",
      group,
      fields: fields.filter((item) => placeGroupForField(item.id)?.id === group.id),
    });
  }
  return steps;
}

function FieldControl({
  field,
  value,
  error,
  onChange,
}: {
  field: Ds160Field;
  value: Ds160AnswerValue | undefined;
  error?: string;
  onChange: (value: Ds160AnswerValue) => void;
}) {
  const showingDna = !field.blankDoesNotApply && (value === DOES_NOT_APPLY || value === DO_NOT_KNOW);
  if (field.type === "select" || field.type === "yesno") {
    return (
      <div className="ex-option-list" role="group" aria-label={field.labelEs} id={field.id} tabIndex={-1}>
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
            <span aria-hidden="true">{value === option.value ? <VkIcon name="check" size={16} /> : null}</span>
          </button>
        ))}
        {error ? (
          <p id={`${field.id}-error`} className="ex-field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <div>
        <label className="ex-check">
          <input
            id={field.id}
            type="checkbox"
            checked={value === true}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${field.id}-error` : undefined}
            onChange={(event) => onChange(event.target.checked)}
          />
          <span>{field.labelEs}</span>
        </label>
        {error ? (
          <p id={`${field.id}-error`} className="ex-field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const dna = field.doesNotKnow ? (
    <button
      type="button"
      className="ex-dna"
      aria-pressed={showingDna}
      onClick={() => onChange(showingDna ? "" : DO_NOT_KNOW)}
    >
      No lo sé
    </button>
  ) : field.doesNotApply && !field.blankDoesNotApply ? (
    <button
      type="button"
      className="ex-dna"
      aria-pressed={showingDna}
      onClick={() => onChange(showingDna ? "" : DOES_NOT_APPLY)}
    >
      No aplica
    </button>
  ) : null;

  if (COUNTRY_FIELD_IDS.has(field.id) && !showingDna) {
    return (
      <CountryField
        id={field.id}
        label={field.labelEs}
        value={typeof value === "string" ? value : ""}
        error={error}
        onChange={onChange}
      />
    );
  }

  if ((field.id === "usState" || field.id === "usContactState") && !showingDna) {
    return (
      <div className="ex-field">
        <label htmlFor={field.id}>{field.labelEs}</label>
        <select
          id={field.id}
          value={typeof value === "string" ? value : ""}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${field.id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Elige un estado</option>
          {US_STATES.map((state) => (
            <option key={state.code} value={state.code}>
              {state.name}
            </option>
          ))}
        </select>
        {error ? (
          <p id={`${field.id}-error`} className="ex-field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (showingDna) {
    return (
      <div className="ex-field">
        {dna}
        {error ? (
          <p id={`${field.id}-error`} className="ex-field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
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
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${field.id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        {dna}
        {error ? (
          <p id={`${field.id}-error`} className="ex-field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const inputType =
    field.type === "date" ? "date" : field.type === "number" ? "number" : field.type === "email" ? "email" : field.type === "tel" ? "tel" : "text";
  return (
    <div className="ex-field">
      <label htmlFor={field.id}>{field.labelEs}</label>
      <input
        id={field.id}
        className={MONO_FIELDS.has(field.id) || field.type === "date" || field.type === "number" ? "mono" : undefined}
        type={inputType}
        inputMode={field.type === "tel" ? "tel" : field.type === "email" ? "email" : field.type === "number" ? "numeric" : undefined}
        autoComplete={
          field.type === "email" ? "email" : field.type === "tel" ? "tel" : field.id === "surnames" ? "family-name" : field.id === "givenNames" ? "given-name" : undefined
        }
        value={value === null || value === undefined || value === DOES_NOT_APPLY ? "" : String(value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${field.id}-error` : undefined}
        onChange={(event) =>
          onChange(field.type === "number" ? (event.target.value === "" ? null : Number(event.target.value)) : event.target.value)
        }
      />
      {field.id === "homePostal" ? <p className="ex-field-note">Si no lo sabes, déjalo en blanco.</p> : null}
      {dna}
      {error ? (
        <p id={`${field.id}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
