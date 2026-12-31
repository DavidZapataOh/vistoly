"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Disclosure } from "@/components/app/disclosure";
import { ScanIcon } from "@/components/app/scanner-icons";
import { ScannerHeader } from "@/components/app/scanner-header";
import {
  clearDraft,
  draftSnapshot,
  subscribeDraft,
  writeDraft,
  type ScanDraft,
} from "@/lib/scan/storage";
import {
  clampDurationDays,
  durationContext,
  durationLabel,
  durationRangeId,
} from "@/lib/visa-engine/duration";
import { isScanComplete } from "@/lib/visa-engine/parse-answers";
import { questionIndex, SCAN_QUESTIONS, SCAN_STEP_COUNT } from "@/lib/visa-engine/questions";
import {
  DEFAULT_DURATION_DAYS,
  DURATION_MAX,
  DURATION_MIN,
  type QuestionId,
  type ScanAnswers,
  type TieValue,
} from "@/lib/visa-engine/types";
import "@/app/scanner.css";

function currentAnswered(questionId: QuestionId, answers: ScanAnswers): boolean {
  if (questionId === "durationDays") return typeof answers.durationDays === "number";
  if (questionId === "ties") return Array.isArray(answers.ties);
  return Boolean(answers[questionId]);
}

export function ScannerApp({ savedToAccount = false }: { savedToAccount?: boolean }) {
  const router = useRouter();
  const snapshot = useSyncExternalStore(
    subscribeDraft,
    () => draftSnapshot(window.localStorage),
    () => draftSnapshot(null),
  );
  const draft = JSON.parse(snapshot) as ScanDraft;
  const step = questionIndex(draft.cardId);
  const question = SCAN_QUESTIONS[step] ?? SCAN_QUESTIONS[0];
  const answers = draft.answers;
  const durationDays = clampDurationDays(answers.durationDays ?? DEFAULT_DURATION_DAYS);
  const progress = Math.round(((step + 1) / SCAN_STEP_COUNT) * 100);

  const canContinue = question
    ? question.id === "durationDays" || question.id === "ties" || currentAnswered(question.id, answers)
    : false;

  function save(next: ScanDraft) {
    writeDraft(window.localStorage, next);
  }

  function setAnswers(nextAnswers: ScanAnswers, cardId: QuestionId | null = question.id) {
    save({ ...draft, answers: nextAnswers, cardId });
  }

  function selectCard(value: string) {
    if (!question || question.type !== "cards") return;
    setAnswers({ ...answers, [question.id]: value });
  }

  function toggleTie(value: TieValue) {
    const current = Array.isArray(answers.ties) ? [...answers.ties] : [];
    const index = current.indexOf(value);
    if (index >= 0) current.splice(index, 1);
    else current.push(value);
    setAnswers({ ...answers, ties: current });
  }

  function setDuration(days: number) {
    setAnswers({ ...answers, durationDays: clampDurationDays(days) });
  }

  function goBack() {
    if (step <= 0) return;
    const previous = SCAN_QUESTIONS[step - 1];
    save({ ...draft, cardId: previous?.id ?? "purpose" });
  }

  function goNext() {
    if (!question) return;
    let nextAnswers = answers;
    if (question.id === "durationDays" && typeof answers.durationDays !== "number") {
      nextAnswers = { ...answers, durationDays };
    }
    if (question.id === "ties" && !Array.isArray(answers.ties)) {
      nextAnswers = { ...nextAnswers, ties: [] };
    }
    if (step < SCAN_STEP_COUNT - 1) {
      const upcoming = SCAN_QUESTIONS[step + 1];
      save({ ...draft, answers: nextAnswers, cardId: upcoming?.id ?? question.id });
      return;
    }
    save({ ...draft, answers: nextAnswers, cardId: question.id });
    if (isScanComplete(nextAnswers) || isScanComplete({ ...nextAnswers, durationDays, ties: nextAnswers.ties ?? [] })) {
      router.push("/resultado");
    }
  }

  function restart() {
    clearDraft(window.localStorage);
  }

  if (!question) {
    return (
      <main className="scan-shell">
        <p className="scan-wrap">Cargando tu diagnóstico…</p>
      </main>
    );
  }

  const durationCtx = durationContext(durationDays);
  const activeRange = durationRangeId(durationDays);

  return (
    <main className="scan-shell">
      <ScannerHeader
        badge={`Paso ${step + 1} de ${SCAN_STEP_COUNT}`}
        actionLabel="Reiniciar"
        onAction={restart}
        showProgress
        progress={progress}
      />

      <section className="scan-wrap" aria-live="polite">
        <h1 className="scan-q-title">{question.title}</h1>
        <p className="scan-q-subtitle">{question.subtitle}</p>

        {question.type === "cards" || question.type === "multi" ? (
          <div className="scan-card-grid">
            {(question.options ?? []).map((option) => {
              const selected =
                question.type === "multi"
                  ? Array.isArray(answers.ties) && answers.ties.includes(option.value as TieValue)
                  : answers[question.id] === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  className="scan-option-card"
                  aria-pressed={selected}
                  onClick={() =>
                    question.type === "multi" ? toggleTie(option.value as TieValue) : selectCard(option.value)
                  }
                >
                  <span className="scan-option-top">
                    <span className="scan-option-icon">
                      <ScanIcon name={option.icon} />
                    </span>
                    <span className="scan-option-check">{selected ? <ScanIcon name="check" size={12} /> : null}</span>
                  </span>
                  <span className="scan-option-title">{option.label}</span>
                  <span className="scan-option-desc">{option.desc}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="scan-duration-panel">
            <div className="scan-range-chips">
              {(question.ranges ?? []).map((range) => (
                <button
                  key={range.id}
                  type="button"
                  className="scan-range-chip"
                  aria-pressed={activeRange === range.id}
                  onClick={() => setDuration(range.days)}
                >
                  <span className="scan-range-chip-label">{range.label}</span>
                  <span className="scan-range-chip-sub">{range.sub}</span>
                </button>
              ))}
            </div>
            <div className="scan-slider-readout">
              <span className="scan-slider-value">{durationLabel(durationDays)}</span>
              <span className={"scan-slider-context" + (durationCtx.warn ? " warn" : "")}>{durationCtx.text}</span>
            </div>
            <input
              className="scan-days-slider"
              type="range"
              min={DURATION_MIN}
              max={DURATION_MAX}
              value={durationDays}
              aria-label="Días estimados de viaje"
              onChange={(event) => setDuration(Number(event.target.value))}
            />
            <div className="scan-slider-scale">
              <span>3 días</span>
              <span>15 días</span>
              <span>30 días</span>
              <span>60 días</span>
              <span>90 días</span>
            </div>
          </div>
        )}

        <Disclosure key={question.id} summary="¿Por qué pregunta esto un cónsul?">
          {question.why}
        </Disclosure>

        <div className="scan-nav-actions">
          <button
            type="button"
            className="scan-btn-back"
            onClick={goBack}
            style={{ visibility: step === 0 ? "hidden" : "visible" }}
          >
            <ScanIcon name="back" size={16} />
            Anterior
          </button>
          <button type="button" className="scan-btn-primary" onClick={goNext} disabled={!canContinue}>
            {step === SCAN_STEP_COUNT - 1 ? "Ver mi diagnóstico" : "Continuar"}
            <ScanIcon name="next" size={16} />
          </button>
        </div>

        <p className="scan-local-note">
          <ScanIcon name="lock" size={15} />
          {savedToAccount
            ? "Tus respuestas se guardan en tu cuenta."
            : "Tus respuestas se quedan en este navegador hasta que decidas guardarlas."}
        </p>
      </section>
    </main>
  );
}
