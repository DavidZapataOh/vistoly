"use client";

import Link from "next/link";
import { MoneyInput } from "@/components/app/money-input";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { COUNTRY_FIELD_IDS, CountryField } from "@/components/app/country-field";
import { LIST_FIELD_IDS, ListField } from "@/components/app/list-field";
import { PLACE_GROUPS, PlaceFields, placeGroupForField, type PlaceGroup } from "@/components/app/place-fields";
import { MonthDate } from "@/components/app/month-date";
import { RepeatList } from "@/components/app/repeat-list";
import { VkIcon } from "@/components/app/visual-kit";
import { clientChapters, clientFieldsForChapter, clientProgress } from "@/lib/expediente/client-schema";
import {
  proposedIssueDate,
  toggleFor,
  toggleValue,
  checklistItems,
  checklistPatch,
  type DossierScreen,
} from "@/lib/expediente/screens";
import {
  isParentUnknown,
  parentForScreen,
  parentUnknownAnswers,
  RELATIVES_OPTIONS,
  relativesInUs,
} from "@/lib/expediente/family";
import { optionsFor } from "@/lib/expediente/options";
import { createSaveQueue, savesSettled, type SaveResult, type SaveState } from "@/lib/expediente/save-queue";
import {
  returnDate,
  tripNotes,
  US_HISTORY_OPTIONS,
  usHistory,
} from "@/lib/expediente/trip";
import {
  isStudent,
  isSupervisorUnknown,
  supervisorUnknownAnswers,
  withPreviousJob,
} from "@/lib/expediente/work";
import { entryTitle, screenHints, screenLabels, screenNote, screenTitle } from "@/lib/expediente/screen-copy";
import { MONTH_DATE_FIELDS } from "@/lib/expediente/month-date";
import { entryFields, isEntryBlank, repeatUi } from "@/lib/expediente/repeat-screens";
import { changePatch, hiddenScreenFields, screenAnswers, screenIssues, wizardSteps, type WizardStep } from "@/lib/expediente/wizard";
import { countryLabel, loadCountries, type CountryOption } from "@/lib/geo/places";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import { US_STATES } from "@/lib/geo/us-states";
import { DOES_NOT_APPLY, DO_NOT_KNOW, stepIssues } from "@/lib/visa-engine/answer-validation";
import { boxRule } from "@/lib/ds160/limits";
import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";
import { MAX_ANSWER_LENGTH } from "@/lib/visa-engine/ds160/validate";
import { entryAnswers, readEntries, repeatGroup, writeEntries, type RepeatEntry } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers, Ds160AnswerValue, Ds160Field } from "@/lib/visa-engine/ds160/types";
import "@/app/(app)/expediente/expediente.css";

const MONO_FIELDS = new Set(["passportNumber", "birthDate", "passportIssueDate", "passportExpiryDate", "arrivalDate", "tripEndDate", "nationalId"]);

/** A single checkbox per person replaces the button under each name. */
const PARENT_NAME_FIELDS = new Set([
  "fatherSurnames",
  "fatherGivenNames",
  "motherSurnames",
  "motherGivenNames",
  "previousSupervisor",
  "previousSupervisorSurnames",
]);
/** Short lists that sit among other questions open as a menu instead of a column of buttons. */
const MENU_FIELDS = new Set([
  "payerRelationship",
  "companionRelationship",
  "usContactRelationship",
  "relativeRelationship",
  "relativeStatus",
  "fatherStatus",
  "motherStatus",
  "occupationArea",
  "militaryBranch",
  "lastStayPeriod",
]);
const US_STATE_FIELDS = new Set(["usState", "usContactState", "usDriverLicenseState"]);

async function sendAnswers(travelerId: string, patch: Ds160Answers, onSession: (open: boolean) => void): Promise<SaveResult | null> {
  const body = JSON.stringify({ answers: patch });
  const response = await fetch(`/api/expediente/${travelerId}/answers`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body,
    // Finishes even if the page closes. Browsers refuse it above 64 KB.
    keepalive: body.length < 20_000,
  });
  onSession(response.status !== 401);
  if (await redirectIfPersonalConsentRequired(response, "/expediente")) return null;
  return response.ok ? ((await response.json()) as SaveResult) : null;
}

/** What was written in a search box without choosing anything, which would be lost without a word. */
function unfinishedSearch(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>("main [data-unfinished]");
}

/** Where the traveler is, kept in the browser history so that the phone's back button goes one screen back. */
type Place = { screenId: string; entry: { listId: string; index: number; part: number } | null };
const placeInHistory = () => (window.history.state as { vistolyPlace?: Place } | null)?.vistolyPlace ?? null;

/** Answers the traveler gave, apart from what the passport and the diagnosis already said. */
function hasOwnAnswers(step: WizardStep, answers: Ds160Answers, prefills: Ds160Answers): boolean {
  return step.fields.some(({ id }) => {
    const value = answers[id];
    return value !== undefined && value !== null && value !== "" && value !== prefills[id];
  });
}

export function ExpedienteWizard({ chapterId }: { chapterId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const requestedQuestion = searchParams.get("pregunta");
  const opensAtEnd = searchParams.get("fin") === "1";
  /** One answer is being corrected from the DS-160 guide, and the way out leads back there. */
  const fromGuide = searchParams.get("desde") === "guia";
  const chapters = clientChapters();
  const chapterIndex = Math.max(0, chapters.findIndex((chapter) => chapter.id === chapterId));
  const chapter = chapters[chapterIndex] ?? chapters[0];
  const [answers, setAnswers] = useState<Ds160Answers>({});
  const [manualStep, setManualStep] = useState<number | null>(null);
  const [travelerId, setTravelerId] = useState<string | null>(requestedViajero);
  const [canEdit, setCanEdit] = useState(true);
  const [autosave, setAutosave] = useState<SaveState>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [sessionOpen, setSessionOpen] = useState(true);
  /** Something missing that has no box on this screen. */
  const [elsewhere, setElsewhere] = useState<{ text: string; href?: string } | null>(null);
  const [canScan, setCanScan] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // The passport opens as a list to confirm. Once the traveler edits it, it stays a form.
  const [formOpen, setFormOpen] = useState(Boolean(requestedQuestion));
  // Another job, trip, or person being written, and which of its screens is open.
  const [entry, setEntry] = useState<{ listId: string; index: number; part: number } | null>(null);
  const [saves] = useState(() => createSaveQueue((id, patch) => sendAnswers(id, patch, setSessionOpen), setAutosave));

  const fields = clientFieldsForChapter(chapter.id, answers);
  const steps = wizardSteps(chapter.id, fields);
  const shownStep = requestedQuestion ? steps.findIndex((item) => item.fields.some((itemField) => itemField.id === requestedQuestion)) : -1;
  // A question hidden by another answer of its screen still opens that screen.
  const linkedStep = shownStep < 0 && requestedQuestion ? steps.findIndex((item) => item.screen.fields.includes(requestedQuestion)) : shownStep;
  // Without the kind of job, its screens have nothing to show.
  const needsKind = steps[linkedStep]?.screen.id.startsWith("previous-") && !answers.previousJobKind;
  const askedStep = needsKind ? steps.findIndex((item) => item.screen.id === "previous-job-question") : linkedStep;
  const step = Math.min(manualStep ?? (askedStep >= 0 ? askedStep : 0), Math.max(steps.length - 1, 0));
  const setStep = (next: number) => {
    remember({ screenId: steps[next]?.screen.id ?? "", entry: null });
    setManualStep(next);
    setFormOpen(false);
  };
  const current = steps[Math.min(step, Math.max(steps.length - 1, 0))];
  const entryGroup = entry ? repeatGroup(entry.listId)! : null;
  const entries = entry && entryGroup ? readEntries(entryGroup, answers[entry.listId]) : [];
  const entryScreens = entry ? repeatUi(entry.listId).screens : [];
  const entryScreen = entry ? entryScreens[entry.part] : undefined;
  const openEntry = entry && entryGroup ? entryAnswers(entryGroup, answers, entries[entry.index] ?? {}) : null;
  const viajeroId = travelerId ?? requestedViajero;
  const confirming =
    current?.screen.confirm === true &&
    loaded &&
    !formOpen &&
    screenIssues(current.fields, screenAnswers(current.screen, current.fields, answers)).length === 0;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const query = requestedViajero ? `?travelerId=${encodeURIComponent(requestedViajero)}` : "";
        await savesSettled();
        const response = await fetch(`/api/expediente${query}`);
        if (response.status === 401) {
          if (!cancelled) setSessionNote("Inicia sesión para guardar tus respuestas. Puedes recorrer las preguntas mientras tanto.");
          return;
        }
        if (await redirectIfPersonalConsentRequired(response, "/expediente")) return;
        if (!response.ok) {
          if (!cancelled) setLoadFailed(true);
          return;
        }
        const data = (await response.json()) as {
          activeTravelerId: string | null;
          accountEmail?: string | null;
          travelers?: Array<{ travelerId: string; role: string }>;
          active: {
            canReadAnswers: boolean;
            answers: Ds160Answers | null;
            prefills?: { mrz?: Ds160Answers; scanner?: Ds160Answers };
          } | null;
        };
        if (cancelled) return;
        setLoadFailed(false);
        setTravelerId(data.activeTravelerId);
        setCanEdit(data.active?.canReadAnswers !== false);
        const saved = data.active?.answers ?? {};
        // A scan is always saved for the account owner, so nobody else gets the button.
        const isOwner = data.travelers?.some((item) => item.travelerId === data.activeTravelerId && item.role === "titular");
        setCanScan(isOwner === true && !saved.passportNumber);
        saves.known(saved);
        setAnswers(data.accountEmail && !saved.email ? { ...saved, email: data.accountEmail } : saved);
        const all = wizardSteps(chapterId, clientFieldsForChapter(chapterId, saved));
        const prefills = { ...data.active?.prefills?.mrz, ...data.active?.prefills?.scanner, email: data.accountEmail ?? "" };
        const pending = all.findIndex((item) => stepIssues(item.fields, saved).length > 0);
        if (requestedQuestion) return;
        if (opensAtEnd) setManualStep(all.length - 1);
        // Someone who left halfway goes on where they were.
        else if (pending > 0 && all.slice(0, pending).some((item) => hasOwnAnswers(item, saved, prefills))) setManualStep(pending);
      } catch {
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [requestedViajero, loadAttempt, saves, chapterId, requestedQuestion, opensAtEnd]);

  const here: Place = { screenId: current?.screen.id ?? "", entry };
  /** Goes one screen forward in the browser history. The screen being left is written first, for the way back. */
  function remember(next: Place) {
    window.history.replaceState({ ...window.history.state, vistolyPlace: here }, "");
    window.history.pushState({ ...window.history.state, vistolyPlace: next, vistolyBack: true }, "");
  }
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") saves.flush();
    };
    const onLeave = () => saves.flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      saves.flush();
    };
  }, [saves]);

  function updatePatch(change: Ds160Answers) {
    const patch = changePatch(answers, change);
    const next = { ...answers, ...patch };
    setFormOpen(true);
    // An answer can hide the linked question, so the screen in view stays put.
    setManualStep(step);
    setAnswers(next);
    setElsewhere(null);
    setErrors((currentErrors) => {
      const copy = { ...currentErrors };
      for (const id of Object.keys(patch)) delete copy[id];
      return copy;
    });
    if (travelerId && canEdit) saves.add(travelerId, patch);
  }

  function withEntry(change: Ds160Answers): string {
    const next: RepeatEntry[] = [...entries];
    next[entry!.index] = { ...next[entry!.index], ...change };
    return writeEntries(next);
  }

  function showIssues(issues: Array<{ id: string; message: string }>, messageFor = (issue: { id: string; message: string }) => issue.message) {
    setErrors(Object.fromEntries(issues.map((issue) => [issue.id, messageFor(issue)])));
    const shown = issues.map((issue) => document.getElementById(issue.id)).find(Boolean);
    if (!shown) {
      // A message under a box that is not here would leave Continue doing nothing.
      const field = ds160FieldById(issues[0]!.id);
      setElsewhere({ text: `${field?.labelEs ?? "Falta un dato"}: ${messageFor(issues[0]!)}` });
      return;
    }
    shown.scrollIntoView({ block: "center" });
    shown.focus();
  }

  /** True when something was written without choosing it. The person is told instead of losing it. */
  function stopsAtSearch(): boolean {
    const box = unfinishedSearch();
    if (!box) return false;
    setErrors({ [box.id]: "Elige una opción de la lista." });
    box.scrollIntoView({ block: "center" });
    box.focus();
    return true;
  }

  function goToEntry(next: typeof entry) {
    if (next) remember({ ...here, entry: next });
    // Once written, the way back leads to the list and not into the entry again.
    else if (entry && (window.history.state as { vistolyBack?: boolean } | null)?.vistolyBack) window.history.go(-(entry.part + 1));
    setErrors({});
    setEntry(next);
    window.scrollTo(0, 0);
  }

  function nextOfEntry() {
    if (!entry || !entryScreen || !openEntry || stopsAtSearch()) return;
    const merged = screenAnswers(entryScreen, entryFields(entry.listId, entryScreen, openEntry), openEntry);
    const issues = screenIssues(entryFields(entry.listId, entryScreen, openEntry), merged);
    if (issues.length > 0) {
      showIssues(issues, (issue) => (PARENT_NAME_FIELDS.has(issue.id) && !/^(father|mother)/.test(issue.id) ? "Completa este dato." : issue.message));
      return;
    }
    updatePatch({ [entry.listId]: withEntry(Object.fromEntries(entryScreen.fields.map((id) => [id, merged[id] ?? ""]))) });
    goToEntry(entry.part + 1 < entryScreens.length ? { ...entry, part: entry.part + 1 } : null);
  }

  /** Opening one by mistake leaves nothing behind. */
  function dropBlankEntry() {
    const open = entry ? entries[entry.index] : undefined;
    if (entry && open && isEntryBlank(open)) updatePatch({ [entry.listId]: writeEntries(entries.filter((_, index) => index !== entry.index)) });
  }

  const showPlace = useEffectEvent(() => {
    const place = placeInHistory();
    if (!place) return;
    const index = steps.findIndex((item) => item.screen.id === place.screenId);
    dropBlankEntry();
    setErrors({});
    setElsewhere(null);
    setFormOpen(false);
    // An entry taken out of the list since then is not there to go back to.
    setEntry(place.entry && place.entry.index < readEntries(repeatGroup(place.entry.listId)!, answers[place.entry.listId]).length ? place.entry : null);
    if (index >= 0) setManualStep(index);
    window.scrollTo(0, 0);
  });
  useEffect(() => {
    const onPop = () => showPlace();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function backFromEntry() {
    if (!entry) return;
    window.history.back();
  }

  async function goNext() {
    if (stopsAtSearch()) return;
    const stepFields = current?.fields ?? [];
    const merged = current ? screenAnswers(current.screen, stepFields, answers) : answers;
    const issues = screenIssues(stepFields, merged);
    if (issues.length > 0) {
      const none = current?.screen.checklistNone;
      const listed = new Set(none ? checklistItems(stepFields).map((item) => item.id) : []);
      showIssues(issues, (issue) =>
        listed.has(issue.id)
          ? `Marca lo que sea tu caso o elige “${none}”.`
          : issue.id === "usesSocialMedia"
            ? "Escribe al menos una red o marca que no usas."
            : issue.id === "countriesVisited"
              ? "Agrega un país o marca que no has salido de Colombia."
              : (PARENT_NAME_FIELDS.has(issue.id) && !/^(father|mother)/.test(issue.id)) || (issue.id === "monthlyIncome" && !isStudent(merged))
                ? "Completa este dato."
                : issue.message,
      );
      return;
    }
    if (merged !== answers) setAnswers(merged);
    if (travelerId && canEdit) {
      const saved = await saves.commit(travelerId, merged, stepFields.map((item) => item.id));
      if (!saved) {
        setSaveFailed(true);
        return;
      }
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
    setSaveFailed(false);
    if (fromGuide) {
      // The new answer may have opened questions further on.
      const opened = steps.findIndex((item, index) => index > step && stepIssues(item.fields, merged).length > 0);
      if (opened < 0) {
        router.push(withViajero("/ds160", viajeroId));
        return;
      }
      setStep(opened);
      window.scrollTo(0, 0);
      return;
    }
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
    setElsewhere(null);
    if (fromGuide) {
      router.push(withViajero("/ds160", viajeroId));
      return;
    }
    if (step > 0) {
      if ((window.history.state as { vistolyBack?: boolean } | null)?.vistolyBack) {
        window.history.back();
        return;
      }
      setManualStep(step - 1);
      setFormOpen(false);
      window.scrollTo(0, 0);
      return;
    }
    const previous = chapters[chapterIndex - 1];
    router.push(previous ? withViajero(`/expediente/${previous.id}?fin=1`, viajeroId) : withViajero("/expediente", viajeroId));
  }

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
          const saved = travelerId && canEdit && !loadFailed ? await saves.commit(travelerId, answers) : {};
          // The second time the traveler already knows and leaves anyway.
          if (!saved && !saveFailed) setSaveFailed(true);
          else router.push("/cuenta");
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
              {steps.map((item) => (
                <span key={item.screen.id} className={stepIssues(item.fields, answers).length === 0 ? "on" : ""} />
              ))}
            </div>
            {entry && entryScreen && openEntry ? (
              <>
                <h1 className="ex-title">{entryTitle(entryScreen, openEntry)}</h1>
                {screenNote(entryScreen, openEntry) ? <p className="ex-screen-note">{screenNote(entryScreen, openEntry)}</p> : null}
                <ScreenFields
                  key={`${entry.index}-${entryScreen.id}`}
                  screen={entryScreen}
                  fields={entryFields(entry.listId, entryScreen, openEntry)}
                  answers={openEntry}
                  errors={errors}
                  onPatch={(answer) => {
                    const change = withPreviousJob(openEntry, answer);
                    updatePatch({ [entry.listId]: withEntry(change) });
                    setErrors((shown) => Object.fromEntries(Object.entries(shown).filter(([id]) => !(id in change))));
                  }}
                />
              </>
            ) : current ? (
              <>
                <h1 className="ex-title">
                  {current.screen.confirm && !confirming ? current.screen.formTitleEs : screenTitle(current.screen, answers)}
                </h1>
                {screenNote(current.screen, answers) ? <p className="ex-screen-note">{screenNote(current.screen, answers)}</p> : null}
                {/* Answers that arrive late would erase what the traveler just typed. */}
                {!loaded || loadFailed ? null : confirming ? (
                  <AnswerList fields={current.fields} labels={current.screen.labels} answers={screenAnswers(current.screen, current.fields, answers)} />
                ) : (
                  <ScreenFields
                    key={current.screen.id}
                    screen={current.screen}
                    fields={current.fields}
                    answers={answers}
                    errors={errors}
                    onPatch={updatePatch}
                    scanHref={current.screen.id === "passport" && canScan ? "/pasaporte" : undefined}
                    onOpenEntry={(listId, index) => goToEntry({ listId, index, part: 0 })}
                    onOpenFirst={(listId) => {
                      // The kind of job has its own question, and only an old answer lacks it.
                      const ids = repeatGroup(listId)!.fields.filter((id) => id !== "previousJobKind" || !answers.previousJobKind);
                      setErrors({});
                      setStep(steps.findIndex((item) => item.fields.some((itemField) => ids.includes(itemField.id))));
                      window.scrollTo(0, 0);
                    }}
                  />
                )}
                {confirming && current.screen.id === "passport" && proposedIssueDate(answers) ? (
                  <p className="ex-screen-note after">Calculamos la fecha de expedición. Compárala con tu pasaporte.</p>
                ) : null}
              </>
            ) : (
              <h1 className="ex-title">{chapter.labelEs}</h1>
            )}

            {loadFailed ? (
              <div role="alert">
                <p className="ex-field-error">No pudimos abrir tus respuestas. Revisa tu internet.</p>
                <button
                  type="button"
                  className="ex-btn-secondary"
                  onClick={() => {
                    setLoaded(false);
                    setLoadFailed(false);
                    setLoadAttempt((count) => count + 1);
                  }}
                >
                  Intentar otra vez
                </button>
              </div>
            ) : null}
            {elsewhere ? (
              <p className="ex-field-error" role="alert">
                {elsewhere.text}
              </p>
            ) : null}
            {saveFailed ? (
              <p className="ex-field-error" role="alert">
                {sessionOpen ? (
                  "No pudimos guardar tus respuestas. Revisa tu internet y toca Continuar otra vez."
                ) : (
                  <>
                    Tu sesión se cerró y lo último no se guardó. <Link href="/entrar">Entra otra vez</Link>.
                  </>
                )}
              </p>
            ) : null}
            <div className="ex-nav-actions">
              {confirming ? (
                <button
                  type="button"
                  className="ex-btn-back"
                  onClick={() => {
                    if (current) setAnswers(screenAnswers(current.screen, current.fields, answers));
                    setFormOpen(true);
                  }}
                >
                  Corregir
                </button>
              ) : (
                <button type="button" className="ex-btn-back" onClick={entry ? backFromEntry : goBack}>
                  Anterior
                </button>
              )}
              <button
                type="button"
                className="ex-btn-primary"
                disabled={!loaded || loadFailed}
                onClick={() => (entry ? nextOfEntry() : void goNext())}
              >
                {confirming ? "Está bien" : fromGuide && !entry ? "Guardar y volver" : entry && entry.part + 1 === entryScreens.length ? "Guardar" : "Continuar"}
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

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function shortDate(value: string): string {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return date ? `${Number(date[3])} ${MONTHS[Number(date[2]) - 1]} ${date[1]}` : value;
}

function AnswerList({
  fields,
  labels,
  answers,
}: {
  fields: Ds160Field[];
  labels?: Record<string, string>;
  answers: Ds160Answers;
}) {
  const [countries, setCountries] = useState<CountryOption[]>([]);
  useEffect(() => {
    let cancelled = false;
    void loadCountries().then((list) => {
      if (!cancelled) setCountries(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function display(field: Ds160Field): string {
    const value = String(answers[field.id] ?? "");
    if (field.type === "date") return shortDate(value);
    if (COUNTRY_FIELD_IDS.has(field.id)) return countryLabel(value, countries);
    return field.options?.find((option) => option.value === value)?.labelEs ?? value;
  }

  return (
    <dl className="ex-answer-list">
      {fields
        .filter((field) => String(answers[field.id] ?? "") !== "")
        .map((field) => (
          <div key={field.id}>
            <dt>{labels?.[field.id] ?? field.labelEs.replace(" del pasaporte", "").replace("Fecha de ", "").replace(/^./, (letter) => letter.toUpperCase())}</dt>
            <dd>{display(field)}</dd>
          </div>
        ))}
    </dl>
  );
}

/** One question that answers two DS-160 fields at once. */
function choiceFor(screenId: string, answers: Ds160Answers) {
  if (screenId === "us-history") return { fieldId: "beenToUs", options: US_HISTORY_OPTIONS, selected: usHistory(answers) };
  if (screenId === "relatives") {
    return { fieldId: "immediateRelativesInUs", options: RELATIVES_OPTIONS, selected: relativesInUs(answers) };
  }
  return null;
}

function ScreenFields({
  screen,
  fields,
  answers,
  errors,
  onPatch,
  scanHref,
  onOpenEntry,
  onOpenFirst,
}: {
  screen: DossierScreen;
  fields: Ds160Field[];
  answers: Ds160Answers;
  errors: Record<string, string>;
  onPatch: (patch: Ds160Answers) => void;
  scanHref?: string;
  onOpenEntry?: (listId: string, index: number) => void;
  onOpenFirst?: (listId: string) => void;
}) {
  const hidden = hiddenScreenFields(screen.id, answers);
  const labels = screenLabels(screen, answers);
  const hints = screenHints(screen, answers);
  const labelled = fields
    .filter((field) => !hidden.has(field.id))
    .map((field) => ({
      ...field,
      labelEs: labels[field.id] ?? field.labelEs,
      // Only a student may leave the income out.
      doesNotApply: field.id === "monthlyIncome" ? isStudent(answers) : field.doesNotApply,
      options: optionsFor(field, screen.id, answers),
    }));
  const choice = choiceFor(screen.id, answers);
  const parent = parentForScreen(screen.id);
  const unknown = parent
    ? {
        labelEs: parent === "father" ? "No sé nada de mi papá" : "No sé nada de mi mamá",
        checked: isParentUnknown(parent, answers),
        patch: (checked: boolean) => parentUnknownAnswers(parent, checked),
      }
    : screen.id === "previous-workplace" && answers.previousJobKind === "employed"
      ? { labelEs: "No recuerdo a mi jefe", checked: isSupervisorUnknown(answers), patch: supervisorUnknownAnswers }
      : null;
  const back = screen.id === "trip-dates" && answers.specificPlans !== "yes" ? returnDate(answers) : null;
  const place = (group: PlaceGroup) => (
    <PlaceFields
      key={group.id}
      group={group}
      fields={labelled}
      answers={answers}
      errors={errors}
      onPatch={onPatch}
      hints={hints}
    />
  );

  const issueDate = screen.id === "passport" ? proposedIssueDate(answers) : null;
  const notes: Record<string, string> = { ...tripNotes(answers), ...(issueDate ? { passportIssueDate: "La calculamos con el vencimiento. Compárala con tu pasaporte." } : {}) };
  const control = (field: Ds160Field) => (
    <FieldControl
      field={field}
      value={answers[field.id] || (field.id === "passportIssueDate" && issueDate) || screen.defaults?.[field.id] || answers[field.id]}
      error={errors[field.id]}
      hint={hints[field.id]}
      note={notes[field.id]}
      homeCountry={String(answers[field.id === "permanentResidenceCountry" ? "nationality" : "homeCountry"] ?? "")}
      onChange={(value) => onPatch({ [field.id]: value })}
    />
  );

  if (screen.checklistNone) {
    return (
      <div className="ex-screen">
        <Checklist
          noneLabel={screen.checklistNone}
          title={screen.titleEs}
          fields={labelled}
          answers={answers}
          errors={errors}
          onPatch={onPatch}
          control={control}
        />
      </div>
    );
  }

  return (
    <div className="ex-screen">
      {scanHref ? (
        <Link href={scanHref} className="ex-scan-link">
          Escanear mi pasaporte
        </Link>
      ) : null}
      {choice ? (
        <>
          <div className="ex-option-list" role="group" aria-label={screen.titleEs} id={choice.fieldId} tabIndex={-1}>
            {choice.options.map((option) => (
              <button
                key={option.value}
                type="button"
                className="ex-option-row"
                aria-pressed={choice.selected === option.value}
                onClick={() => onPatch(option.answers)}
              >
                <span className="ex-option-title">{option.labelEs}</span>
                <span aria-hidden="true">{choice.selected === option.value ? <VkIcon name="check" size={16} /> : null}</span>
              </button>
            ))}
            {errors[choice.fieldId] ? (
              <p id={`${choice.fieldId}-error`} className="ex-field-error" role="alert">
                {errors[choice.fieldId]}
              </p>
            ) : null}
          </div>
          {choice.selected === "been" ? (
            <label className="ex-check">
              <input
                id="hadUsVisa"
                type="checkbox"
                checked={answers.hadUsVisa === "no"}
                onChange={(event) => onPatch({ hadUsVisa: event.target.checked ? "no" : "yes" })}
              />
              <span>Nunca he tenido visa</span>
            </label>
          ) : null}
        </>
      ) : null}
      {labelled.map((field) => {
        if (field.type === "repeat") {
          return (
            <RepeatList
              key={field.id}
              listId={field.id}
              answers={answers}
              error={errors[field.id]}
              onPatch={onPatch}
              onOpen={(index) => onOpenEntry?.(field.id, index)}
              onOpenFirst={() => onOpenFirst?.(field.id)}
            />
          );
        }
        const group = placeGroupForField(field.id);
        if (group) return group.id !== "mailing" && group.countryId === field.id ? place(group) : null;
        const toggle = toggleFor(screen, field.id, answers);
        if (toggle) {
          return (
            <div key={field.id}>
              <label className="ex-check">
                <input
                  id={field.id}
                  type="checkbox"
                  checked={answers[field.id] === toggle.checked}
                  aria-invalid={errors[field.id] ? true : undefined}
                  aria-describedby={errors[field.id] ? `${field.id}-error` : undefined}
                  onChange={(event) =>
                    onPatch({ [field.id]: toggleValue(toggle, event.target.checked) })
                  }
                />
                <span>{field.labelEs}</span>
              </label>
              {errors[field.id] ? (
                <p id={`${field.id}-error`} className="ex-field-error" role="alert">
                  {errors[field.id]}
                </p>
              ) : null}
            </div>
          );
        }
        return (
          <div key={field.id}>
            {screen.leads?.[field.id] ? <p className="ex-screen-note">{screen.leads[field.id]}</p> : null}
            {(field.type === "select" || field.type === "yesno") &&
            screen.fields.length > 1 &&
            (fields.length > 1 || screen.id === "photo") &&
            screen.titleAsks !== field.id &&
            !MENU_FIELDS.has(field.id) ? <p className="ex-group-label">{field.labelEs}</p> : null}
            {control(field)}
            {field.id === "stayLengthDays" && back ? (
              <p className="ex-screen-note after">
                Regresas el <strong>{shortDate(back)}</strong>
              </p>
            ) : null}
            {field.id === "usState" && answers.stayType === "hotel" ? (
              <p className="ex-screen-note after">Si aún no reservas, pon el hotel donde piensas quedarte.</p>
            ) : null}
          </div>
        );
      })}
      {unknown ? (
        <label className="ex-check">
          <input
            type="checkbox"
            checked={unknown.checked}
            onChange={(event) => onPatch(unknown.patch(event.target.checked))}
          />
          <span>{unknown.labelEs}</span>
        </label>
      ) : null}
      {screen.id === "home" ? (
        <>
          <label className="ex-check">
            <input
              type="checkbox"
              checked={answers.mailingSame !== "no"}
              onChange={(event) => onPatch({ mailingSame: event.target.checked ? "yes" : "no" })}
            />
            <span>Esta es también mi dirección de correspondencia</span>
          </label>
          {answers.mailingSame === "no" ? place(MAILING_GROUP) : null}
        </>
      ) : null}
    </div>
  );
}

/** Yes/no questions to read as one list. The follow-up opens right under the case it belongs to. */
function Checklist({
  noneLabel,
  title,
  fields,
  answers,
  errors,
  onPatch,
  control,
}: {
  noneLabel: string;
  title: string;
  fields: Ds160Field[];
  answers: Ds160Answers;
  errors: Record<string, string>;
  onPatch: (patch: Ds160Answers) => void;
  control: (field: Ds160Field) => ReactNode;
}) {
  const items = checklistItems(fields);
  const none = items.every((item) => answers[item.id] === "no");
  const error = items.map((item) => errors[item.id]).find(Boolean);
  return (
    <>
      <ul className="ex-checklist" aria-label={title}>
        {items.map((item) => (
          <li key={item.id}>
            <label>
              <input
                id={item.id}
                type="checkbox"
                checked={answers[item.id] === "yes"}
                aria-describedby={error ? "checklist-error" : undefined}
                onChange={(event) => onPatch(checklistPatch(items, answers, item.id, event.target.checked))}
              />
              <span>{item.labelEs}</span>
            </label>
            {answers[item.id] === "yes" ? (
              <div className="ex-checklist-more">
                {fields
                  .filter((field) => field.showIf?.field === item.id)
                  .map((field) => (
                    <div key={field.id}>{control(field)}</div>
                  ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="ex-option-row"
        aria-pressed={none}
        onClick={() => onPatch(Object.fromEntries(items.map((item) => [item.id, none ? "" : "no"])))}
      >
        <span className="ex-option-title">{noneLabel}</span>
        <span aria-hidden="true">{none ? <VkIcon name="check" size={16} /> : null}</span>
      </button>
      {error ? (
        <p id="checklist-error" className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

function FieldControl({
  field,
  value,
  error,
  hint,
  note,
  homeCountry,
  onChange,
}: {
  homeCountry?: string;
  field: Ds160Field;
  hint?: string;
  note?: string;
  value: Ds160AnswerValue | undefined;
  error?: string;
  onChange: (value: Ds160AnswerValue) => void;
}) {
  const showingDna = !field.blankDoesNotApply && (value === DOES_NOT_APPLY || value === DO_NOT_KNOW);
  if ((field.type === "select" || field.type === "yesno") && !MENU_FIELDS.has(field.id)) {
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

  // Most people know both names of their parents. The button for only one of them waits until it is needed.
  const dna = PARENT_NAME_FIELDS.has(field.id) && !showingDna && !(error && /^(father|mother)/.test(field.id)) ? null : field.doesNotKnow ? (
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
      {field.doesNotApplyEs ?? "No aplica"}
    </button>
  ) : null;

  if (LIST_FIELD_IDS.has(field.id)) {
    return (
      <ListField
        id={field.id}
        label={field.labelEs}
        value={typeof value === "string" ? value : ""}
        error={error}
        homeCountry={homeCountry}
        onChange={onChange}
      />
    );
  }

  if (MONTH_DATE_FIELDS.has(field.id)) {
    return <MonthDate id={field.id} label={field.labelEs} value={typeof value === "string" ? value : ""} error={error} onChange={onChange} />;
  }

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

  if ((US_STATE_FIELDS.has(field.id) || MENU_FIELDS.has(field.id)) && !showingDna) {
    const isState = US_STATE_FIELDS.has(field.id);
    const options = isState
      ? US_STATES.map((state) => ({ value: state.code, labelEs: state.name }))
      : (field.options ?? []);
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
          <option value="">{isState ? "Elige un estado" : "Elige una opción"}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.labelEs}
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
        <p className="ex-country-label">{field.labelEs}</p>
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
          rows={field.id.endsWith("Duties") ? 2 : 4}
          maxLength={boxRule(field.id)?.max ?? MAX_ANSWER_LENGTH}
          placeholder={hint}
          value={typeof value === "string" ? value : ""}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${field.id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        {boxRule(field.id) ? (
          <p className="ex-field-note">
            {typeof value === "string" ? value.length : 0} de {boxRule(field.id)!.max} letras
          </p>
        ) : null}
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
      {field.id === "monthlyIncome" ? (
        <MoneyInput
          id={field.id}
          value={value}
          invalid={Boolean(error)}
          describedBy={error ? `${field.id}-error` : undefined}
          onChange={onChange}
        />
      ) : (
      <input
        id={field.id}
        className={MONO_FIELDS.has(field.id) || field.type === "date" || field.type === "number" ? "mono" : undefined}
        type={inputType}
        placeholder={hint}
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
      )}
      {field.id === "homePostal" ? <p className="ex-field-note">Si no lo sabes, déjalo en blanco.</p> : null}
      {note ? <p className="ex-field-note">{note}</p> : null}
      {dna}
      {error ? (
        <p id={`${field.id}-error`} className="ex-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
