"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { StepRail } from "@/components/app/visual-kit";
import type { CeacFieldRow, CeacPagePayload } from "@/lib/ds160/ceac-pages";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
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

type SavedAccess = { applicationId: string; securityQuestion: string; securityAnswer: string };

type UnlockedPayload = {
  unlocked: true;
  status: string;
  travelers: TravelerCard[];
  activeTravelerId: string | null;
  pages: CeacPagePayload[];
  openRedFlags: number;
  missingRequired: number;
  missingHref?: string | null;
  signed: boolean;
  canSign: boolean;
  pdfGenerated: boolean;
  ceacMeta: SavedAccess | null;
};

type GuidePayload = LockedPayload | UnlockedPayload;

const OFFICIAL_URL = "https://ceac.state.gov/genniv/";
const NO_ACCESS: SavedAccess = { applicationId: "", securityQuestion: "", securityAnswer: "" };

const STEPS = [
  { short: "Inglés", title: "Tus respuestas en inglés" },
  { short: "Abre", title: "Abre la página oficial" },
  { short: "Copia", title: "Copia tus respuestas" },
  { short: "Firma", title: "Sube la foto, firma y envía" },
] as const;

/** The form takes these as a checkbox beside the box, so there is nothing to paste. */
const CHECKBOX_VALUES: Record<string, string> = {
  "DOES NOT APPLY": "Does Not Apply",
  "DO NOT KNOW": "Do Not Know",
};

function checkboxName(field: CeacFieldRow): string | undefined {
  return field.entry ? undefined : CHECKBOX_VALUES[field.valueEn];
}

type Place = { step: number; part: number; row?: string };
const FIRST_PLACE: Place = { step: 0, part: 0 };
const placeKey = (travelerId: string | null) => `vistoly-guia-${travelerId ?? ""}`;

/** Where this person left the guide. Only positions are kept, never an answer. */
function savedPlace(travelerId: string | null, parts: number): Place {
  try {
    const saved = JSON.parse(window.localStorage.getItem(placeKey(travelerId)) ?? "null") as Partial<Place> | null;
    const within = (value: unknown, count: number) => (Number.isInteger(value) ? Math.min(Math.max(value as number, 0), Math.max(count - 1, 0)) : 0);
    return saved ? { step: within(saved.step, STEPS.length), part: within(saved.part, parts), row: typeof saved.row === "string" ? saved.row : undefined } : FIRST_PLACE;
  } catch {
    return FIRST_PLACE;
  }
}

function savePlace(travelerId: string | null, place: Place) {
  try {
    window.localStorage.setItem(placeKey(travelerId), JSON.stringify(place));
  } catch {
    // Without storage the guide opens at the start.
  }
}

/** The pages with boxes to copy. The one to sign has a step of its own. */
const copyPages = (pages: CeacPagePayload[]) => pages.filter((page) => page.id !== "sign-submit" && page.fields.length > 0);

const isInEnglish = (pages: CeacPagePayload[]) => pages.every((page) => page.fields.every((field) => field.valueEn || !field.sourceEs));

export function Ds160Copilot() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const [payload, setPayload] = useState<GuidePayload | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [place, setPlace] = useState<Place>(FIRST_PLACE);
  const [copied, setCopied] = useState<ReadonlySet<string>>(new Set());
  const [access, setAccess] = useState<SavedAccess>(NO_ACCESS);
  const [accessNote, setAccessNote] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const top = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    /** The guide opens in English by itself. What was already translated is not sent again. */
    async function translate(travelerId: string) {
      try {
        const response = await fetch(`/api/ds160/${travelerId}/translate`, { method: "POST" });
        const result = response.ok ? ((await response.json()) as { problem?: string | null }) : null;
        if (!cancelled) setFailure(result ? (result.problem ?? null) : `${response.status}`);
        const reloaded = response.ok ? await fetch(`/api/ds160?travelerId=${encodeURIComponent(travelerId)}`) : null;
        const data = reloaded?.ok ? ((await reloaded.json()) as GuidePayload) : null;
        if (!cancelled && data) setPayload(data);
      } catch {
        // What is still missing shows with a way to try again.
      } finally {
        if (!cancelled) setTranslating(false);
      }
    }
    async function load() {
      try {
        const query = requestedViajero ? `?travelerId=${encodeURIComponent(requestedViajero)}` : "";
        const response = await fetch(`/api/ds160${query}`);
        if (response.status === 401) {
          if (!cancelled) setSessionNote("Inicia sesión para abrir tu guía.");
          return;
        }
        if (await redirectIfPersonalConsentRequired(response, "/ds160")) return;
        if (!response.ok) {
          if (!cancelled) setSessionNote("No pudimos abrir tu guía. Revisa tu internet y vuelve a entrar.");
          return;
        }
        const data = (await response.json()) as GuidePayload;
        if (cancelled) return;
        setSessionNote(null);
        setPayload(data);
        setCopied(new Set());
        setAccess((data.unlocked && data.ceacMeta) || NO_ACCESS);
        setAccessNote(null);
        setActionNote(null);
        const last = data.unlocked ? savedPlace(data.activeTravelerId, copyPages(data.pages).length) : FIRST_PLACE;
        setPlace(last);
        setShowAll(last.row !== undefined);
        const pending = data.unlocked && !isInEnglish(data.pages) ? data.activeTravelerId : null;
        setTranslating(pending !== null);
        if (pending) await translate(pending);
      } catch {
        if (!cancelled) setSessionNote("No pudimos abrir tu guía. Revisa tu internet y vuelve a entrar.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [requestedViajero, attempt]);

  const guide = payload?.unlocked ? payload : null;
  const pages = guide ? copyPages(guide.pages) : [];
  const currentPage = pages[place.part];
  const preparer = guide?.pages.find((page) => page.id === "sign-submit")?.fields ?? [];
  const ownWords = pages.flatMap((page) => page.fields).filter((field) => field.sourceEs);
  const inEnglish = isInEnglish(pages);
  const travelers = payload?.travelers.filter((traveler) => traveler.canReadAnswers) ?? [];
  const activeId = payload?.activeTravelerId ?? requestedViajero;
  const accessChanged = JSON.stringify(access) !== JSON.stringify(guide?.ceacMeta ?? NO_ACCESS);
  const withParts = place.step === 2;
  const progress = Math.round(((place.step + (withParts && pages.length > 0 ? place.part / pages.length : 0)) / STEPS.length) * 100);

  // Back from a correction, the answer that was changed is in view.
  const returnRow = place.row;
  useEffect(() => {
    if (!returnRow) return;
    document.getElementById(`fila-${returnRow}`)?.scrollIntoView({ block: "center" });
    savePlace(activeId, { step: place.step, part: place.part });
  }, [returnRow, activeId, place.step, place.part]);

  function goTo(step: number, part = 0) {
    const next = { step, part };
    setPlace(next);
    savePlace(activeId, next);
    setActionNote(null);
    window.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
  }

  const goNext = () => (withParts && place.part + 1 < pages.length ? goTo(place.step, place.part + 1) : goTo(place.step + 1));
  function goBack() {
    if (withParts && place.part > 0) goTo(place.step, place.part - 1);
    // The step before is read from its end.
    else goTo(place.step - 1, place.step === 3 ? Math.max(pages.length - 1, 0) : 0);
  }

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
      setCopied((done) => new Set(done).add(id));
    } catch {
      setActionNote("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  }

  async function saveAccess(): Promise<boolean> {
    if (!activeId || !guide) return false;
    setBusy(true);
    setAccessNote(null);
    try {
      const response = await fetch(`/api/ds160/${activeId}/ceac-meta`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(access),
      });
      if (!response.ok) {
        setAccessNote("No se guardó. Llena las tres casillas y revisa que el número esté completo.");
        return false;
      }
      setPayload({ ...guide, ceacMeta: access });
      setAccessNote("Guardado.");
      return true;
    } catch {
      setAccessNote("No se guardó. Revisa tu internet.");
      return false;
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
        setActionNote("No pudimos hacer el PDF. Revisa que no falte ninguna respuesta.");
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "vistoly-ds160-verificacion.pdf";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setActionNote("No pudimos hacer el PDF. Revisa tu internet.");
    } finally {
      setBusy(false);
    }
  }

  async function markSigned() {
    if (!activeId || !guide) return;
    setBusy(true);
    setActionNote(null);
    try {
      const response = await fetch(`/api/ds160/${activeId}/sign`, { method: "POST" });
      if (!response.ok) {
        setActionNote(response.status === 409 ? "Todavía falta algo en tus respuestas." : "No se pudo guardar. Inténtalo de nuevo.");
        return;
      }
      setPayload({ ...guide, signed: true });
    } catch {
      setActionNote("No se pudo guardar. Revisa tu internet.");
    } finally {
      setBusy(false);
    }
  }

  const problem = guide && !guide.signed ? problemOf(guide) : null;
  const problemNote = problem ? (
    <p className="ds-note" role="status">
      {problem.text}{" "}
      <Link href={withViajero(problem.href, activeId)} onClick={() => savePlace(activeId, place)}>
        {problem.action}
      </Link>
    </p>
  ) : null;

  if (!guide) {
    return (
      <ExpedienteShell badge="DS-160" progress={0} exitHref="/expediente">
        <main className="ex-wrap-wide ds-guide">
          <h1 className="ex-title">Tu guía para el DS-160</h1>
          {!payload && !sessionNote ? (
            <p className="ex-subtitle" role="status">Abriendo tus respuestas…</p>
          ) : (
            <>
              <p className="ex-subtitle">Te dejamos las respuestas en inglés y te decimos dónde va cada una en la página oficial.</p>
              {sessionNote ? <p className="ds-note">{sessionNote}</p> : null}
              <section className="ds-card ds-lock">
                <h2>Se abre cuando terminas tus respuestas y pagas</h2>
                <StepRail
                  current="revision"
                  steps={[
                    { id: "revision", label: "Revisión", icon: "review" },
                    { id: "pago", label: "Pago", icon: "stamp" },
                    { id: "guia", label: "Guía", icon: "folder" },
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
            </>
          )}
        </main>
      </ExpedienteShell>
    );
  }

  return (
    <ExpedienteShell badge="DS-160" progress={guide.signed ? 100 : progress} exitHref="/expediente">
      <main className="ex-wrap-wide ds-guide">
        {travelers.length > 1 ? (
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

        <nav aria-label="Pasos de la guía">
          <ol className="ds-steps">
            {STEPS.map((step, index) => (
              <li key={step.short}>
                <button type="button" className={index < place.step ? "done" : undefined} aria-current={index === place.step ? "step" : undefined} onClick={() => goTo(index)}>
                  <span className="ds-step-number">{index + 1}</span>
                  <span>{step.short}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <h1 className="ex-title" ref={top} tabIndex={-1}>
          {STEPS[place.step]!.title}
        </h1>

        {place.step === 0 ? (
          <>
            <p className="ex-subtitle" role="status">
              {inEnglish
                ? "Ya están listas. En los pasos que siguen las copias en la página del gobierno de Estados Unidos, que es donde se envía el DS-160."
                : translating
                  ? "Estamos pasando tus respuestas a inglés. Tarda unos segundos…"
                  : `No pudimos pasar todo a inglés. Tus respuestas siguen guardadas.${failure ? ` (Código: ${failure})` : ""}`}
            </p>
            {problemNote}
            {!inEnglish ? (
              translating ? null : (
                <button type="button" className="ex-btn-primary ds-again" onClick={() => setAttempt(attempt + 1)}>
                  Intentar otra vez
                </button>
              )
            ) : ownWords.length > 0 ? (
              <section className="ds-card">
                <h2>Así quedó lo que escribiste</h2>
                <ul className="ds-rows">
                  {ownWords.map((field) => (
                    <li key={field.id} className="ds-row">
                      <div>
                        <p className="ds-question">{field.questionEs ?? field.ceacLabelEn}</p>
                        <p className="ds-source">{field.sourceEs}</p>
                        <p className="ds-answer" lang="en">{field.valueEn}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="ds-muted ds-after">Lo tradujo una inteligencia artificial, que solo recibió estos textos.</p>
              </section>
            ) : null}
            {translating ? null : (
              <button type="button" className="ds-link" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? "Ocultar mis respuestas" : "Ver o cambiar mis respuestas"}
              </button>
            )}
            {showAll ? (
              <div className="ds-all">
                {pages.map((page, part) => (
                  <details key={page.id} className="ds-card" open={place.part === part && place.row ? true : undefined}>
                    <summary>{page.titleEs}</summary>
                    <ul className="ds-rows">
                      {page.fields.map((field) => (
                        <ReviewRow
                          key={field.id}
                          field={field}
                          href={field.editHref ? withViajero(field.editHref, activeId) : undefined}
                          onEdit={() => savePlace(activeId, { step: 0, part, row: field.id })}
                        />
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        {place.step === 1 ? (
          <>
            <p className="ds-note ds-phone">Desde aquí es más fácil en un computador. Entra a vistoly.com con tu misma cuenta.</p>
            <ol className="ds-tasks">
              <li>
                <h2>Abre la página</h2>
                <p>Se abre aparte. Deja esta también abierta.</p>
                <a href={OFFICIAL_URL} target="_blank" rel="noreferrer" className="ex-btn-primary">
                  Abrir la página oficial
                </a>
              </li>
              <li>
                <h2>Empieza tu solicitud</h2>
                <p>
                  En la lista escoge <b>COLOMBIA, BOGOTA</b>. Escribe las letras de la imagen y oprime <b>START AN APPLICATION</b>.
                </p>
              </li>
              <li>
                <h2>Guarda tu número</h2>
                <p>
                  La página te da un número, que allá se llama <b>Application ID</b>, y te pide escoger una pregunta de seguridad. Con eso
                  puedes volver a entrar si se cierra. Guárdalo aquí. Se guarda cifrado.
                </p>
                <form
                  className="ds-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveAccess();
                  }}
                >
                  {(
                    [
                      ["applicationId", "Número de tu solicitud"],
                      ["securityQuestion", "Pregunta que escogiste"],
                      ["securityAnswer", "Tu respuesta"],
                    ] as const
                  ).map(([id, label]) => (
                    <label key={id}>
                      {label}
                      <input
                        value={access[id]}
                        onChange={(event) => {
                          setAccess({ ...access, [id]: event.target.value });
                          setAccessNote(null);
                        }}
                        autoComplete="off"
                        data-private
                      />
                    </label>
                  ))}
                  <button type="submit" className="ex-btn-back" disabled={busy || !accessChanged}>
                    Guardar
                  </button>
                  {accessNote ? <p className="ds-muted" role="status">{accessNote}</p> : null}
                </form>
                {guide.ceacMeta ? (
                  <p className="ds-after">
                    Si se cierra la página, ábrela otra vez, oprime <b>RETRIEVE AN APPLICATION</b> y pon ese número.
                  </p>
                ) : null}
              </li>
            </ol>
          </>
        ) : null}

        {place.step === 2 ? (
          <>
            {place.part === 0 ? <p className="ex-subtitle">Pon las dos páginas lado a lado y ve en orden, de arriba abajo.</p> : null}
            {problemNote}
            {currentPage ? (
              <section className="ds-card">
                <PageHeading page={currentPage} part={place.part} total={pages.length} />
                <ul className="ds-rows">
                  {currentPage.fields.map((field) => (
                    <CopyRow key={field.id} field={field} copied={copied.has(field.id)} onCopy={copyValue} />
                  ))}
                </ul>
              </section>
            ) : null}
            <p className="ds-note">
              Antes de seguir, oprime <b>Save</b> en la página oficial. Si la dejas quieta unos minutos se cierra y pierdes lo que no
              guardaste.
            </p>
          </>
        ) : null}

        {place.step === 3 ? (
          <>
            {guide.signed ? <p className="ds-note" role="status">Listo. Tu DS-160 quedó firmado.</p> : problemNote}
            <ol className="ds-tasks">
              <li>
                <h2>Sube tu foto</h2>
                <p>La página te la pide cuando terminas las preguntas.</p>
              </li>
              <li>
                <h2>Revisa el resumen</h2>
                <p>La página te muestra todo lo que pusiste. Compáralo con tus respuestas antes de firmar.</p>
                <button type="button" className="ex-btn-back" onClick={() => void downloadPdf()} disabled={busy}>
                  Descargar mis respuestas en PDF
                </button>
                {guide.pdfGenerated ? null : <p className="ds-after">Si lo descargas, ya no puedes pedir la devolución de tu pago.</p>}
              </li>
              <li>
                <h2>Di que te ayudamos</h2>
                <ul className="ds-rows">
                  {preparer.map((field) => (
                    <CopyRow key={field.id} field={field} copied={copied.has(field.id)} onCopy={copyValue} />
                  ))}
                </ul>
              </li>
              <li>
                <h2>Firma y envía</h2>
                <p>
                  Escribe el número de tu pasaporte y las letras de la imagen. Después oprime <b>Sign and Submit Application</b>. Cuando lo
                  oprimes ya no puedes cambiar nada.
                </p>
              </li>
              <li>
                <h2>Guarda la confirmación</h2>
                <p>Es la hoja con tu foto y un código de barras. Imprímela, porque la llevas a la cita.</p>
              </li>
            </ol>
          </>
        ) : null}

        {actionNote ? <p className="ds-note" role="alert">{actionNote}</p> : null}

        <div className="ex-nav-actions">
          {place.step > 0 || place.part > 0 ? (
            <button type="button" className="ex-btn-back" onClick={goBack}>
              Anterior
            </button>
          ) : null}
          {place.step === 0 && !inEnglish ? null : place.step < STEPS.length - 1 ? (
            <button
              type="button"
              className="ex-btn-primary"
              disabled={busy}
              onClick={() => {
                if (place.step !== 1 || !accessChanged) goNext();
                else void saveAccess().then((saved) => (saved ? goNext() : undefined));
              }}
            >
              Siguiente
            </button>
          ) : guide.signed ? null : (
            <button type="button" className="ex-btn-primary" onClick={() => void markSigned()} disabled={busy || problem !== null}>
              Ya lo firmé
            </button>
          )}
        </div>
      </main>
    </ExpedienteShell>
  );
}

function problemOf(guide: UnlockedPayload): { text: string; action: string; href: string } | null {
  if (guide.missingRequired > 0) {
    return {
      text: guide.missingRequired === 1 ? "Te falta una respuesta." : `Te faltan ${guide.missingRequired} respuestas.`,
      action: "Completar",
      href: guide.missingHref ?? "/expediente/revision",
    };
  }
  if (guide.openRedFlags > 0) return { text: "Hay algo en tus respuestas que no cuadra. Míralo antes de firmar.", action: "Ver qué es", href: "/expediente/revision" };
  return null;
}

function PageHeading({ page, part, total }: { page: CeacPagePayload; part: number; total: number }) {
  return (
    <header className="ds-page-heading">
      <p className="ds-muted">
        Parte {part + 1} de {total}
      </p>
      <h2>{page.titleEs}</h2>
      <p className="ds-muted">En la página oficial se llama “{page.titleEn}”.</p>
    </header>
  );
}

/** A name that goes in as it was written needs no second line. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toUpperCase();

function ReviewRow({ field, href, onEdit }: { field: CeacFieldRow; href?: string; onEdit: () => void }) {
  const checkbox = checkboxName(field);
  return (
    <li className="ds-row" id={`fila-${field.id}`}>
      <div>
        <p className="ds-question">{field.questionEs ?? field.ceacLabelEn}</p>
        <p className="ds-answer">{field.answerEs || field.sourceEs || (field.valueEn ? null : "Sin respuesta")}</p>
        {field.valueEn && (checkbox || plain(field.valueEn) !== plain(field.answerEs ?? "")) ? (
          <p className="ds-english">
            <span>En inglés:</span> {checkbox ?? field.valueEn}
          </p>
        ) : field.sourceEs && !field.valueEn ? (
          <p className="ds-pending">Falta pasarlo a inglés</p>
        ) : null}
        {/^(No recordabas|El formulario también)/.test(field.helperEs) ? <p className="ds-helper">{field.helperEs}</p> : null}
      </div>
      {href ? (
        <Link href={href} className="ds-edit" onClick={onEdit} aria-label={`Cambiar: ${field.questionEs ?? field.ceacLabelEn}`}>
          Cambiar
        </Link>
      ) : (
        <span className="ds-ours">Lo pusimos nosotros</span>
      )}
    </li>
  );
}

function CopyRow({ field, copied, onCopy }: { field: CeacFieldRow; copied: boolean; onCopy: (id: string, value: string) => Promise<void> }) {
  const checkbox = checkboxName(field);
  let value: ReactNode;
  if (!field.valueEn) value = <span className="ds-pending">{field.sourceEs ? "Falta pasarlo a inglés" : "Sin respuesta"}</span>;
  else if (checkbox) value = <>Marca la casilla “{checkbox}”</>;
  else if (field.entry === "mark") value = <>Marca <b>{field.valueEn}</b></>;
  else if (field.entry === "list") value = <>Elige <b>{field.valueEn}</b></>;
  else value = <b>{field.valueEn}</b>;
  return (
    <li className="ds-row">
      <div>
        <p className="ds-question">{field.questionEs ?? field.ceacLabelEn}</p>
        {field.questionEs ? <p className="ds-label" lang="en">{field.ceacLabelEn}</p> : null}
        <p className="ds-value">{value}</p>
        {field.entry === "date" && field.valueEn && !checkbox ? <p className="ds-helper">El día, el mes y el año van en casillas separadas.</p> : null}
        {field.helperEs ? <p className="ds-helper">{field.helperEs}</p> : null}
      </div>
      {field.valueEn && !checkbox && !field.entry ? (
        <button type="button" className="ds-copy" data-copied={copied} onClick={() => void onCopy(field.id, field.valueEn)}>
          {copied ? "Copiado" : "Copiar"}
        </button>
      ) : null}
    </li>
  );
}
