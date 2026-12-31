"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ExpedienteShell, formatCop } from "@/components/app/expediente-shell";
import { VkIcon, chapterIcon } from "@/components/app/visual-kit";
import { clientChapters, clientFieldsForChapter, clientProgress } from "@/lib/expediente/client-schema";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import { reviewIssueCopy } from "@/lib/expediente/review-summary";
import { fieldIssue, isValidAnswer } from "@/lib/visa-engine/answer-validation";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import "@/app/(app)/expediente/expediente.css";

type Flag = {
  id: string;
  titleEs: string;
  detailEs: string;
  citation: string | null;
  chapter: string;
  severity: string;
};

type ReviewState = {
  status: string;
  unlocked: boolean;
  missing: Array<{ id: string; chapter: string; labelEs: string }>;
  flags: Flag[];
  blockers?: { missing: Array<{ id: string; chapter: string; labelEs: string }>; flags: Flag[] };
};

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
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState(199000);
  const viajeroId = travelerId ?? requestedViajero;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const query = requestedViajero ? `?travelerId=${encodeURIComponent(requestedViajero)}` : "";
        const response = await fetch(`/api/expediente${query}`);
        if (await redirectIfPersonalConsentRequired(response, "/expediente/revision")) return;
        if (!response.ok) {
          if (!cancelled) setNote("Inicia sesión para validar tu expediente.");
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
        if (!cancelled) setNote("Inicia sesión para validar tu expediente.");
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
      const mustAnswer = field.required || field.doesNotApply === true || field.doesNotKnow === true;
      if (!mustAnswer && blank) return [];
      const message = fieldIssue(field, answers[field.id]);
      if (!message) return [];
      return [{ id: field.id, chapter: field.chapter, labelEs: field.labelEs, kind: blank ? "missing" : "invalid" as const }];
    }),
  );
  const missingCount = issues.filter((item) => item.kind === "missing").length;
  const invalidCount = issues.filter((item) => item.kind === "invalid").length;

  async function validate() {
    if (!travelerId) {
      setMissing(
        chapters.flatMap((chapter) =>
          clientFieldsForChapter(chapter.id, answers)
            .filter((field) => field.required && !isValidAnswer(field, answers[field.id]))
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
        <h1 className="ex-title">Revisa tu expediente antes de seguir</h1>

        <div className="ex-app-grid">
          <div>
            {chapters.map((chapter) => {
              const count = progress.chapters[chapter.id] ?? { done: 0, total: 0 };
              const complete = count.total > 0 && count.done === count.total;
              const chapterMissing = issues.filter((item) => item.chapter === chapter.id);
              return (
                <section key={chapter.id} className="ex-panel ex-summary">
                  <div className="ex-summary-head">
                    <h2 className="ex-summary-title">
                      <VkIcon name={chapterIcon(chapter.id)} size={16} /> {chapter.labelEs}{" "}
                      <span className={`ex-status-pill ${complete ? "done" : "review"}`}>
                        {complete ? "Completo" : `${count.done}/${count.total}`}
                      </span>
                    </h2>
                    <Link
                      href={withViajero(
                        chapterMissing[0]
                          ? `/expediente/${chapter.id}?pregunta=${encodeURIComponent(chapterMissing[0].id)}`
                          : `/expediente/${chapter.id}`,
                        viajeroId,
                      )}
                      className="ex-edit-link"
                    >
                      Editar
                    </Link>
                  </div>
                  {chapterMissing.length > 0 ? (
                    <ul className="ex-kv">
                      {chapterMissing.map((item) => (
                        <li key={item.id} className="ex-kv-row">
                          <VkIcon name="alert" size={14} />
                          <Link href={withViajero(`/expediente/${chapter.id}?pregunta=${encodeURIComponent(item.id)}`, viajeroId)}>
                            {item.labelEs}
                            {item.kind === "invalid" ? " · formato incorrecto" : ""}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <ul className="ex-kv">
                      {clientFieldsForChapter(chapter.id, answers)
                        .filter((field) => answers[field.id] !== undefined && answers[field.id] !== "")
                        .slice(0, 4)
                        .map((field) => (
                          <li key={field.id} className="ex-kv-row">
                            <span>{field.labelEs}</span>
                            <span>{String(answers[field.id])}</span>
                          </li>
                        ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          <aside className="ex-side">
            <div className="ex-panel ex-flags">
              <div className="ex-flags-head">
                <h2 className="ex-side-title" style={{ margin: 0 }}>
                  Revisión de coherencia
                </h2>
                <span className={`ex-status-pill ${flags.length ? "review" : "done"}`}>
                  {flags.length ? `${flags.length} abierto${flags.length === 1 ? "" : "s"}` : "Sin pendientes"}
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
                  <Link href={withViajero(`/expediente/${flag.chapter}`, viajeroId)} className="ex-edit-link">
                    Corregir en la sección
                  </Link>
                </div>
              ))}
            </div>

            <div className="ex-panel ex-pay-card">
              <h2 className="ex-pay-title">Pago cuando el DS-160 esté listo</h2>
              <div className="ex-price-box">
                <div className="ex-price-line total">
                  <span>Servicio Vistoly</span>
                  <span className="amt">{formatCop(price)}</span>
                </div>
                <p className="ex-fee-note">
                  Tasa consular aparte · <span className="ex-mono">USD 185</span>. La pagas directo en el portal oficial.
                </p>
              </div>
              <button type="button" className="ex-btn-primary" onClick={() => void validate()} disabled={busy}>
                Validar expediente
              </button>
              {unlocked ? (
                <p className="ex-pay-block ok">Expediente listo. Ya puedes pasar al pago.</p>
              ) : (
                <p className="ex-pay-block">
                  {missingCount + invalidCount > 0
                    ? `${reviewIssueCopy(missingCount, invalidCount)}.`
                    : "Valida el expediente para ver si ya puede quedar listo."}
                </p>
              )}
              {note ? <p className="ex-pay-text">{note}</p> : null}
              {unlocked ? (
                <Link href="/checkout" className="ex-btn-primary" style={{ marginTop: 12 }}>
                  Ir a pagar · {formatCop(price)}
                </Link>
              ) : null}
            </div>
          </aside>
        </div>
      </main>
    </ExpedienteShell>
  );
}
