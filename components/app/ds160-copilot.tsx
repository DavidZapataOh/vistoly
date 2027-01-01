"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { StepRail } from "@/components/app/visual-kit";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import type { CeacPagePayload } from "@/lib/ds160/ceac-pages";
import "@/app/(app)/ds160/ds160.css";

type TravelerCard = {
  travelerId: string;
  role: string;
  roleLabel: string;
  isMinor: boolean;
  canReadAnswers: boolean;
  status: string;
  name: string;
  short: string;
  initials: string;
};

type LockedPayload = {
  unlocked: false;
  reason: string;
  status: string;
  travelers: TravelerCard[];
  activeTravelerId: string | null;
};

type UnlockedPayload = {
  unlocked: true;
  status: string;
  travelers: TravelerCard[];
  activeTravelerId: string | null;
  pages: CeacPagePayload[];
  openRedFlags: number;
  missingRequired: number;
  signed: boolean;
  canSign: boolean;
  pdfGenerated: boolean;
  ceacMeta: {
    applicationId: string;
    securityQuestion: string;
    securityAnswer: string;
  } | null;
};

type CopilotPayload = LockedPayload | UnlockedPayload;

function remainingSaveSeconds(startedAt: number): number {
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  return Math.max(0, 15 * 60 - (elapsed % (15 * 60)));
}

/** CEAC takes these as a checkbox beside the field, so there is nothing to paste. */
const CHECKBOX_VALUES: Record<string, string> = {
  "DOES NOT APPLY": "Marca la casilla “Does Not Apply”",
  "DO NOT KNOW": "Marca la casilla “Do Not Know”",
};

export function Ds160Copilot() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const [payload, setPayload] = useState<CopilotPayload | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saveSeconds, setSaveSeconds] = useState(15 * 60);
  const [applicationId, setApplicationId] = useState("");
  const [securityQuestion, setSecurityQuestion] = useState("");
  const [securityAnswer, setSecurityAnswer] = useState("");
  const [metaNote, setMetaNote] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translateNote, setTranslateNote] = useState<string | null>(null);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => setSaveSeconds(remainingSaveSeconds(startedAt)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const query = requestedViajero ? `?travelerId=${encodeURIComponent(requestedViajero)}` : "";
        const response = await fetch(`/api/ds160${query}`);
        if (response.status === 401) {
          if (!cancelled) {
            setSessionNote("Inicia sesión para abrir el copiloto. El pago y el expediente quedan en tu cuenta.");
          }
          return;
        }
        if (await redirectIfPersonalConsentRequired(response, "/ds160")) return;
        if (!response.ok) {
          if (!cancelled) setSessionNote("Cuando el expediente esté pagado, aquí copiarás el DS-160 campo por campo.");
          return;
        }
        const data = (await response.json()) as CopilotPayload;
        if (!cancelled) {
          setPayload(data);
          setPageIndex(0);
          setApplicationId(data.unlocked ? (data.ceacMeta?.applicationId ?? "") : "");
          setSecurityQuestion(data.unlocked ? (data.ceacMeta?.securityQuestion ?? "") : "");
          setSecurityAnswer(data.unlocked ? (data.ceacMeta?.securityAnswer ?? "") : "");
          setMetaNote(null);
          setActionNote(null);
          setTranslateNote(null);
        }
      } catch {
        if (!cancelled) setSessionNote("Cuando el expediente esté pagado, aquí copiarás el DS-160 campo por campo.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [requestedViajero]);

  const pages = payload?.unlocked ? payload.pages : [];
  const untranslated = pages.flatMap((page) => page.fields).filter((field) => field.sourceEs && !field.valueEn).length;
  const currentPage = pages[pageIndex] ?? null;
  const progress = pages.length > 0 ? Math.round(((pageIndex + 1) / pages.length) * 100) : 0;
  const travelers = payload?.travelers.filter((traveler) => traveler.canReadAnswers) ?? [];
  const activeId = payload?.activeTravelerId ?? requestedViajero;
  const minutes = Math.floor(saveSeconds / 60);
  const seconds = String(saveSeconds % 60).padStart(2, "0");

  const signBlockedReason = useMemo(() => {
    if (!payload?.unlocked) return null;
    if (payload.openRedFlags > 0) {
      return "Hay una bandera roja abierta. Corrígelo en la revisión antes de marcar el DS-160 como firmado.";
    }
    if (payload.missingRequired > 0) {
      return "Faltan campos obligatorios. Completa el expediente antes de firmar.";
    }
    if (payload.status !== "pagado" && payload.status !== "firmado") {
      return "El copiloto se firma después del pago.";
    }
    return null;
  }, [payload]);

  async function copyValue(id: string, value: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const field = document.createElement("textarea");
        field.value = value;
        field.setAttribute("readonly", "true");
        field.style.position = "fixed";
        field.style.left = "-9999px";
        document.body.appendChild(field);
        field.select();
        document.execCommand("copy");
        document.body.removeChild(field);
      }
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1600);
    } catch {
      setActionNote("No se pudo copiar. Selecciona el valor y cópialo a mano.");
    }
  }

  async function translate() {
    if (!activeId) return;
    setTranslating(true);
    setTranslateNote(null);
    try {
      const response = await fetch(`/api/ds160/${activeId}/translate`, { method: "POST" });
      const result = response.ok ? ((await response.json()) as { pending: number }) : { pending: 1 };
      const reloaded = await fetch(`/api/ds160?travelerId=${encodeURIComponent(activeId)}`);
      if (reloaded.ok) setPayload((await reloaded.json()) as CopilotPayload);
      if (result.pending > 0) setTranslateNote("No pudimos pasar todo a inglés. Inténtalo de nuevo en un momento.");
    } catch {
      setTranslateNote("No pudimos pasar todo a inglés. Inténtalo de nuevo en un momento.");
    } finally {
      setTranslating(false);
    }
  }

  async function saveMeta() {
    if (!activeId) return;
    setBusy(true);
    setMetaNote(null);
    try {
      const response = await fetch(`/api/ds160/${activeId}/ceac-meta`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId, securityQuestion, securityAnswer }),
      });
      if (!response.ok) {
        setMetaNote("Revisa el Application ID y la pregunta de seguridad.");
        return;
      }
      const saved = (await response.json()) as { applicationIdMasked: string };
      setMetaNote(`Guardado cifrado. Application ID ${saved.applicationIdMasked}.`);
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!activeId) return;
    setBusy(true);
    setActionNote(null);
    try {
      const response = await fetch(`/api/ds160/${activeId}/pdf`);
      if (!response.ok) {
        setActionNote("El PDF se genera cuando el copiloto está desbloqueado.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "vistoly-ds160-verificacion.pdf";
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  }

  async function markSigned() {
    if (!activeId) return;
    setBusy(true);
    setActionNote(null);
    try {
      const response = await fetch(`/api/ds160/${activeId}/sign`, { method: "POST" });
      if (response.status === 409) {
        const body = (await response.json()) as { error?: string };
        setActionNote(
          body.error === "sign_blocked"
            ? "No se puede firmar mientras haya banderas rojas, campos faltantes o el pago pendiente."
            : "El copiloto todavía no está desbloqueado.",
        );
        return;
      }
      if (!response.ok) {
        setActionNote("No se pudo marcar como firmado.");
        return;
      }
      setActionNote("DS-160 marcado como firmado.");
    } finally {
      setBusy(false);
    }
  }

  const locked = !payload || payload.unlocked === false;

  return (
    <ExpedienteShell badge="DS-160" progress={locked ? 8 : progress} exitHref="/expediente">
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Copia tu DS-160 campo por campo</h1>
        <p className="ex-subtitle">Abre CEAC en tu computador y copia cada campo desde aquí.</p>

        {sessionNote ? <p className="ds-note">{sessionNote}</p> : null}

        {locked ? (
          <section className="ds-card ds-lock">
            <h2>El copiloto se abre cuando el expediente está listo y pagado</h2>
            <StepRail
              current="revision"
              steps={[
                { id: "revision", label: "Revisión", icon: "review" },
                { id: "pago", label: "Pago", icon: "stamp" },
                { id: "copia", label: "Copia en CEAC", icon: "folder" },
              ]}
            />
            <div className="ds-actions">
              <Link href="/expediente/revision" className="ex-btn-primary">
                Ir a la revisión
              </Link>
              <Link href="/checkout" className="ex-btn-back">
                Ir al pago
              </Link>
            </div>
          </section>
        ) : (
          <>
            {travelers.length > 0 ? (
              <div className="ex-people" role="group" aria-label="Personas del grupo">
                {travelers.map((traveler) => (
                  <button
                    key={traveler.travelerId}
                    type="button"
                    className="ex-person-chip"
                    aria-pressed={traveler.travelerId === activeId}
                    onClick={() => router.push(withViajero("/ds160", traveler.travelerId))}
                  >
                    <span className="ex-avatar">{traveler.initials}</span>
                    <span>
                      <span className="ex-person-name">{traveler.short}</span>
                      <span className="ex-person-role">{traveler.roleLabel}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="ds-banner" role="status">
              <strong>Guarda en CEAC cada 15 min.</strong>
              <span>
                CEAC cierra la sesión por inactividad. Pulsa Save en CEAC. Próximo aviso en {minutes}:{seconds}.
              </span>
            </div>

            <section className="ds-card">
              <h2>Application ID y pregunta de seguridad</h2>
              <p className="ds-muted">Se guardan cifrados.</p>
              <form
                className="ds-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveMeta();
                }}
              >
                <label>
                  Application ID
                  <input
                    value={applicationId}
                    onChange={(event) => setApplicationId(event.target.value)}
                    autoComplete="off"
                    data-private
                  />
                </label>
                <label>
                  Pregunta de seguridad
                  <input
                    value={securityQuestion}
                    onChange={(event) => setSecurityQuestion(event.target.value)}
                    autoComplete="off"
                    data-private
                  />
                </label>
                <label>
                  Respuesta de seguridad
                  <input
                    value={securityAnswer}
                    onChange={(event) => setSecurityAnswer(event.target.value)}
                    autoComplete="off"
                    data-private
                  />
                </label>
                <button type="submit" className="ex-btn-primary" disabled={busy}>
                  Guardar en la bóveda
                </button>
                {metaNote ? <p className="ds-muted">{metaNote}</p> : null}
              </form>
            </section>

            {untranslated > 0 ? (
              <section className="ds-card">
                <h2>Pasa tus textos a inglés</h2>
                <p className="ds-muted">
                  {untranslated === 1 ? "Un texto que escribiste está" : `${untranslated} textos que escribiste están`} en español.
                  La traducción la hace una inteligencia artificial, que solo recibe lo que escribiste ahí.
                </p>
                <button type="button" className="ex-btn-primary" onClick={() => void translate()} disabled={translating}>
                  {translating ? "Traduciendo…" : "Pasar a inglés"}
                </button>
                {translateNote ? <p className="ds-note" role="alert" style={{ marginTop: 14 }}>{translateNote}</p> : null}
              </section>
            ) : null}

            <div className="ds-stepper" aria-label="Páginas de CEAC">
              {pages.map((page, index) => (
                <button
                  key={page.id}
                  type="button"
                  className="ds-step"
                  aria-current={index === pageIndex}
                  onClick={() => setPageIndex(index)}
                >
                  {page.titleEs}
                </button>
              ))}
            </div>
            <div className="ds-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
              <span style={{ width: `${progress}%` }} />
            </div>

            {currentPage ? (
              <section className="ds-card">
                <h2>{currentPage.titleEn}</h2>
                <p className="ds-muted">{currentPage.titleEs}</p>
                {currentPage.id === "sign-submit" ? (
                  <p className="ds-preparer-yes">YES · Sí</p>
                ) : null}
                {currentPage.fields.map((field) => (
                  <div key={field.id} className="ds-field">
                    <p className="ds-label">{field.ceacLabelEn}</p>
                    {field.sourceEs ? <p className="ds-helper">Escribiste: «{field.sourceEs}»</p> : field.helperEs ? <p className="ds-helper">{field.helperEs}</p> : null}
                    <div className="ds-value-row">
                      {CHECKBOX_VALUES[field.valueEn] && field.id !== "spouseSameAddress" ? (
                        <span className="ds-value">{CHECKBOX_VALUES[field.valueEn]}</span>
                      ) : field.valueEn ? (
                        <>
                          <span className="ds-value">{field.valueEn}</span>
                          <button
                            type="button"
                            className="ds-copy"
                            data-copied={copiedId === field.id}
                            onClick={() => void copyValue(field.id, field.valueEn)}
                          >
                            {copiedId === field.id ? "Copiado" : "Copiar"}
                          </button>
                        </>
                      ) : (
                        <span className="ds-value-empty">
                          {field.sourceEs ? "Falta pasarlo a inglés" : "Sin respuesta en tu expediente"}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </section>
            ) : null}

            <section className="ds-card">
              <h2>Preparador de la solicitud</h2>
              <p className="ds-preparer-yes">YES · Sí</p>
              <p className="ds-muted">
                Did anyone assist you in filling out this application? YES. VISTOLY · TRAVEL AND VISA ASSISTANCE PLATFORM.
              </p>
            </section>

            <div className="ds-actions">
              <button type="button" className="ex-btn-back" onClick={() => void downloadPdf()} disabled={busy}>
                Descargar PDF de verificación
              </button>
              <button
                type="button"
                className="ex-btn-primary"
                onClick={() => void markSigned()}
                disabled={busy || Boolean(signBlockedReason) || payload.signed}
              >
                Marcar como firmado
              </button>
            </div>
            {signBlockedReason ? <p className="ds-note">{signBlockedReason}</p> : null}
            {actionNote ? <p className="ds-muted">{actionNote}</p> : null}
          </>
        )}
      </main>
    </ExpedienteShell>
  );
}
