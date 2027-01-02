"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ExpedienteShell, formatCop } from "@/components/app/expediente-shell";
import { VkIcon, chapterIcon } from "@/components/app/visual-kit";
import { clientChapters, clientFieldsForChapter, clientProgress } from "@/lib/expediente/client-schema";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import { missingDataCopy, reviewSectionCopy } from "@/lib/expediente/review-summary";
import { fieldIssue, isValidAnswer } from "@/lib/visa-engine/answer-validation";
import { mustAnswerField } from "@/lib/visa-engine/ds160/validate";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import "@/app/(app)/expediente/expediente.css";

type Flag = {
  id: string;
  titleEs: string;
  detailEs: string;
  citation: string | null;
  chapter: string;
  fieldId?: string;
  severity: string;
};

type ReviewState = {
  status: string;
  unlocked: boolean;
  missing: Array<{ id: string; chapter: string; labelEs: string }>;
  flags: Flag[];
  blockers?: { missing: Array<{ id: string; chapter: string; labelEs: string }>; flags: Flag[] };
};

const LOAD_FAILED = "No pudimos abrir tu expediente. Revisa tu internet y recarga la página.";

export function ExpedienteReview() {
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const chapters = clientChapters();
  const [answers, setAnswers] = useState<Ds160Answers>({});
  const [travelerId, setTravelerId] = useState<string | null>(requestedViajero);
  const [canEdit, setCanEdit] = useState(true);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [, setMissing] = useState<Array<{ id: string; chapter: string; labelEs: string }>>([]);
  const [unlocked, setUnlocked] = useState(false);
  // Until the answers arrive, everything would look missing.
  const [busy, setBusy] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState(199000);
  const [openChapter, setOpenChapter] = useState<string | null>(null);
  const viajeroId = travelerId ?? requestedViajero;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const query = requestedViajero ? `?travelerId=${encodeURIComponent(requestedViajero)}` : "";
        const response = await fetch(`/api/expediente${query}`);
        if (await redirectIfPersonalConsentRequired(response, "/expediente/revision")) return;
        if (!response.ok) {
          if (!cancelled) setNote(response.status === 401 ? "Inicia sesión para validar tu expediente." : LOAD_FAILED);
          return;
        }
        const data = (await response.json()) as {
          activeTravelerId: string | null;
          readyForCheckout?: boolean;
          active: {
            answers: Ds160Answers | null;
            flags: Flag[];
            status: string;
            canReadAnswers: boolean;
            readyForCheckout?: boolean;
          } | null;
          pricing?: { serviceTotalCop: number };
        };
        if (cancelled) return;
        setTravelerId(data.activeTravelerId);
        setCanEdit(data.active?.canReadAnswers !== false);
        setAnswers(data.active?.answers ?? {});
        setFlags(data.active?.flags ?? []);
        setUnlocked(data.readyForCheckout === true && data.active?.readyForCheckout === true);
        if (data.pricing?.serviceTotalCop) setPrice(data.pricing.serviceTotalCop);
      } catch {
        if (!cancelled) setNote(LOAD_FAILED);
      } finally {
        if (!cancelled) setBusy(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [requestedViajero]);

  const progress = clientProgress(answers);
  const issues = chapters.flatMap((chapter) =>
    clientFieldsForChapter(chapter.id, answers).flatMap((field) => {
      const blank = answers[field.id] === undefined || answers[field.id] === null || answers[field.id] === "";
      if (!mustAnswerField(field) && blank) return [];
      const message = fieldIssue(field, answers[field.id]);
      if (!message) return [];
      return [{ id: field.id, chapter: field.chapter, labelEs: field.labelEs, kind: blank ? "missing" : "invalid" as const }];
    }),
  );
  const missingCount = issues.filter((item) => item.kind === "missing").length;
  const invalidCount = issues.filter((item) => item.kind === "invalid").length;
  const openSections = new Set(issues.map((item) => item.chapter)).size;
  const totalRequired = Object.values(progress.chapters).reduce((sum, chapterCount) => sum + chapterCount.total, 0);
  const roundedPercent = Math.round(((totalRequired - issues.length) / Math.max(totalRequired, 1)) * 100);
  const overallPercent = issues.length > 0 ? Math.min(99, roundedPercent) : roundedPercent;
  const readyToPay = unlocked && issues.length === 0;

  async function validate() {
    if (note === LOAD_FAILED) return;
    if (!travelerId) {
      setMissing(
        chapters.flatMap((chapter) =>
          clientFieldsForChapter(chapter.id, answers)
            .filter((field) => mustAnswerField(field) && !isValidAnswer(field, answers[field.id]))
            .map((field) => ({ id: field.id, chapter: field.chapter, labelEs: field.labelEs })),
        ),
      );
      setUnlocked(false);
      setNote("Faltan campos obligatorios. Complétalos antes de marcar el expediente como listo.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/expediente/${travelerId}/review`, { method: "POST" });
      if (await redirectIfPersonalConsentRequired(response, "/expediente/revision")) return;
      const data = (await response.json()) as ReviewState & { error?: string };
      if (!response.ok) {
        setNote(data.error ?? "No se pudo validar el expediente.");
        return;
      }
      setUnlocked(data.unlocked);
      setMissing(data.missing ?? []);
      setFlags(data.flags ?? []);
      setNote(
        data.unlocked
          ? "Tu DS-160 quedó listo. El siguiente paso es el pago del servicio."
          : "Todavía hay campos o puntos abiertos. Corrígelos para dejar el expediente listo.",
      );
    } catch {
      setNote("No pudimos validar. Revisa tu internet e inténtalo otra vez.");
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit) {
    return (
      <ExpedienteShell badge="Expediente · Revisión" progress={Math.round((progress.chapters_done / Math.max(progress.chapters_total, 1)) * 100)} exitHref={withViajero("/expediente", viajeroId)}>
        <main className="ex-wrap-wide">
          <h1 className="ex-title">Este expediente es privado</h1>
          <p className="ex-subtitle">De otro adulto del grupo solo puedes ver el avance, no revisar sus respuestas.</p>
          <Link href={withViajero("/expediente", viajeroId)} className="ex-btn-primary">
            Volver al expediente
          </Link>
        </main>
      </ExpedienteShell>
    );
  }

  return (
    <ExpedienteShell
      badge="Expediente · Revisión"
      progress={Math.round((progress.chapters_done / Math.max(progress.chapters_total, 1)) * 100)}
      exitHref={withViajero("/expediente", viajeroId)}
    >
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Revisa tu expediente</h1>

        <div className="ex-panel ex-review-summary">
          <ReviewRing percent={overallPercent} label={`${overallPercent}%`} />
          <p className="ex-review-summary-copy">{reviewSectionCopy(missingCount, invalidCount, openSections)}</p>
        </div>

        <div className="ex-app-grid">
          <div>
            {chapters.map((chapter) => {
              const total = progress.chapters[chapter.id]?.total ?? 0;
              const chapterIssues = issues.filter((item) => item.chapter === chapter.id);
              const done = Math.max(0, total - chapterIssues.length);
              const invalidInChapter = chapterIssues.filter((item) => item.kind === "invalid").length;
              const invalid = invalidInChapter > 0;
              const expanded = openChapter === chapter.id;
              const panelId = `pendientes-${chapter.id}`;
              const complete = chapterIssues.length === 0;
              const action = invalid ? "Corregir" : complete ? null : "Completar";
              const href = withViajero(
                chapterIssues[0]
                  ? `/expediente/${chapter.id}?pregunta=${encodeURIComponent(chapterIssues[0].id)}`
                  : `/expediente/${chapter.id}`,
                viajeroId,
              );
              return (
                <section key={chapter.id} className="ex-panel ex-review-card">
                  <div className="ex-review-row">
                    <ReviewRing
                      percent={total > 0 ? Math.round((done / total) * 100) : 100}
                      label={<VkIcon name={complete ? "check" : chapterIcon(chapter.id)} size={18} />}
                      small
                    />
                    <div className="ex-review-copy">
                      <h2 className="ex-summary-title">
                        <span>{chapter.labelEs}</span>
                      </h2>
                      {chapterIssues.length > 0 ? (
                        <button
                          type="button"
                          className={`ex-review-status toggle ${invalid ? "invalid" : "missing"}`}
                          aria-expanded={expanded}
                          aria-controls={panelId}
                          onClick={() => setOpenChapter(expanded ? null : chapter.id)}
                        >
                          <VkIcon name="alert" size={14} />
                          {invalid ? `Corrige ${invalidInChapter}` : done === 0 ? "Sin empezar" : missingDataCopy(chapterIssues.length)}
                          <VkIcon name="chevron" size={16} />
                        </button>
                      ) : (
                        <p className="ex-review-status done">
                          <VkIcon name="check" size={14} />
                          {chapter.id === "foto" && answers.photoLater === "yes" ? "La haces después" : "Completo"}
                        </p>
                      )}
                    </div>
                    {action ? (
                      <Link href={href} className="ex-btn-secondary ex-review-action">
                        {action}
                      </Link>
                    ) : null}
                  </div>
                  {chapterIssues.length > 0 ? (
                    <ul id={panelId} className="ex-review-pending" hidden={!expanded}>
                      {chapterIssues.map((item) => (
                        <li key={item.id}>
                          <Link href={withViajero(`/expediente/${chapter.id}?pregunta=${encodeURIComponent(item.id)}`, viajeroId)}>
                            {item.labelEs}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              );
            })}
          </div>

          <aside className="ex-side">
            {flags.length > 0 ? (
            <div className="ex-panel ex-flags">
              <div className="ex-flags-head">
                <h2 className="ex-side-title" style={{ margin: 0 }}>
                  Revisión de coherencia
                </h2>
                <span className="ex-status-pill review">
                  {flags.length} abierto{flags.length === 1 ? "" : "s"}
                </span>
              </div>
              {flags.map((flag) => (
                <div key={flag.id} className="ex-flag">
                  <p className="ex-flag-q">{flag.titleEs}</p>
                  <p className="ex-flag-text">{flag.detailEs}</p>
                  {flag.citation ? (
                    <p className="ex-flag-source">
                      <strong>Fuente oficial:</strong> {flag.citation}
                    </p>
                  ) : null}
                  <Link href={withViajero(`/expediente/${flag.chapter}${flag.fieldId ? `?pregunta=${encodeURIComponent(flag.fieldId)}` : ""}`, viajeroId)} className="ex-edit-link">
                    {flag.fieldId ? "Corregir" : "Corregir en la sección"}
                  </Link>
                </div>
              ))}
            </div>
            ) : null}

            <div className="ex-panel ex-pay-card">
              <h2 className="ex-pay-title">Pago</h2>
              <div className="ex-price-box">
                <div className="ex-price-line total">
                  <span>Servicio</span>
                  <span className="amt">{formatCop(price)}</span>
                </div>
                <p className="ex-fee-note">
                  USD 185 aparte
                </p>
              </div>
              {readyToPay ? (
                <Link href="/checkout" className="ex-btn-primary">
                  Ir a pagar · {formatCop(price)}
                </Link>
              ) : (
                <button type="button" className="ex-btn-primary" onClick={() => void validate()} disabled={busy}>
                  Validar expediente
                </button>
              )}
              <div role="status">{note ? <p className="ex-pay-text">{note}</p> : null}</div>
            </div>
          </aside>
        </div>
      </main>
    </ExpedienteShell>
  );
}

function ReviewRing({ percent, label, small = false }: { percent: number; label: ReactNode; small?: boolean }) {
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, percent)) / 100) * circumference;
  return (
    <div className={`ex-review-ring${small ? " small" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 44 44">
        <circle className="ex-ring-track" cx="22" cy="22" r={radius} fill="none" strokeWidth="4" />
        <circle
          className="ex-ring-bar"
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span>{label}</span>
    </div>
  );
}
