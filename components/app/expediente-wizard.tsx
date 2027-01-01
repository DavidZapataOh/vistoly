"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { COUNTRY_FIELD_IDS, CountryField } from "@/components/app/country-field";
import { LIST_FIELD_IDS, ListField } from "@/components/app/list-field";
import { PLACE_GROUPS, PlaceFields, placeGroupForField, type PlaceGroup } from "@/components/app/place-fields";
import { VkIcon } from "@/components/app/visual-kit";
import { clientChapters, clientFieldsForChapter, clientProgress } from "@/lib/expediente/client-schema";
import {
  proposedIssueDate,
  screensForChapter,
  SOCIAL_FIELD_IDS,
  socialMediaAnswer,
  toggleValue,
  checklistItems,
  checklistPatch,
  impliedAnswers,
  type DossierScreen,
} from "@/lib/expediente/screens";
import {
  hiddenFamilyFields,
  isParentUnknown,
  parentForScreen,
  parentUnknownAnswers,
  partnerTitle,
  RELATIVES_OPTIONS,
  relativesInUs,
} from "@/lib/expediente/family";
import {
  contactSourceAllowed,
  hiddenTripFields,
  returnDate,
  tripLabels,
  tripTitle,
  US_HISTORY_OPTIONS,
  usHistory,
  withTripAnswers,
} from "@/lib/expediente/trip";
import {
  hiddenWorkFields,
  isStudent,
  isSupervisorUnknown,
  reversedDates,
  supervisorUnknownAnswers,
  withWorkAnswers,
  workHints,
  workLabels,
  workTitle,
} from "@/lib/expediente/work";
import { countryLabel, loadCountries, type CountryOption } from "@/lib/geo/places";
import { withViajero } from "@/lib/expediente/viajero";
import { redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";
import { US_STATES } from "@/lib/geo/us-states";
import { DOES_NOT_APPLY, DO_NOT_KNOW, stepIssues } from "@/lib/visa-engine/answer-validation";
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
]);
const US_STATE_FIELDS = new Set(["usState", "usContactState", "usDriverLicenseState"]);

export function ExpedienteWizard({ chapterId }: { chapterId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedViajero = searchParams.get("viajero");
  const requestedQuestion = searchParams.get("pregunta");
  const chapters = clientChapters();
  const chapterIndex = Math.max(0, chapters.findIndex((chapter) => chapter.id === chapterId));
  const chapter = chapters[chapterIndex] ?? chapters[0];
  const [answers, setAnswers] = useState<Ds160Answers>({});
  const [manualStep, setManualStep] = useState<number | null>(null);
  const [travelerId, setTravelerId] = useState<string | null>(requestedViajero);
  const [canEdit, setCanEdit] = useState(true);
  const [autosave, setAutosave] = useState<"idle" | "saving" | "saved" | null>(null);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  // The passport opens as a list to confirm. Once the traveler edits it, it stays a form.
  const [formOpen, setFormOpen] = useState(Boolean(requestedQuestion));
  const saveChain = useRef(Promise.resolve());
  const saveSeq = useRef(0);

  const fields = clientFieldsForChapter(chapter.id, answers);
  const steps = wizardSteps(chapter.id, fields);
  const linkedStep = requestedQuestion
    ? steps.findIndex((item) => item.fields.some((itemField) => itemField.id === requestedQuestion))
    : -1;
  const step = manualStep ?? (linkedStep >= 0 ? linkedStep : 0);
  const setStep = (next: number) => {
    setManualStep(next);
    setFormOpen(false);
  };
  const current = steps[Math.min(step, Math.max(steps.length - 1, 0))];
  const viajeroId = travelerId ?? requestedViajero;
  const confirming =
    current?.screen.confirm === true &&
    loaded &&
    !formOpen &&
    stepIssues(current.fields, screenAnswers(current.screen, current.fields, answers)).length === 0;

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
          accountEmail?: string | null;
          active: {
            canReadAnswers: boolean;
            answers: Ds160Answers | null;
          } | null;
        };
        if (cancelled) return;
        setTravelerId(data.activeTravelerId);
        setCanEdit(data.active?.canReadAnswers !== false);
        const saved = data.active?.answers ?? {};
        setAnswers(data.accountEmail && !saved.email ? { ...saved, email: data.accountEmail } : saved);
      } catch {
        if (!cancelled) setSessionNote("Inicia sesión para guardar tus respuestas. Puedes recorrer las preguntas mientras tanto.");
      } finally {
        if (!cancelled) setLoaded(true);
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

  function updatePatch(change: Ds160Answers) {
    const patch = withDerivedAnswers(answers, withSocialAnswer(answers, change));
    const next = { ...answers, ...patch };
    setFormOpen(true);
    // An answer can hide the linked question, so the screen in view stays put.
    setManualStep(step);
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
    const merged = current ? screenAnswers(current.screen, stepFields, answers) : answers;
    const issues = stepIssues(stepFields, merged);
    if (merged.specificPlans === "yes" && stepFields.some((item) => item.id === "tripEndDate") && issues.length === 0) {
      if (String(merged.tripEndDate) <= String(merged.arrivalDate)) {
        issues.push({ id: "tripEndDate", message: "El regreso debe ser después de la ida." });
      }
    }
    if (issues.length === 0) {
      for (const id of reversedDates(merged)) {
        if (stepFields.some((item) => item.id === id)) {
          issues.push({ id, message: "Esta fecha debe ser después de la fecha en que empezaste." });
        }
      }
    }
    if (issues.length > 0) {
      const nextErrors: Record<string, string> = {};
      const none = current?.screen.checklistNone;
      const listed = new Set(none ? checklistItems(stepFields).map((item) => item.id) : []);
      for (const issue of issues) {
        nextErrors[issue.id] =
          listed.has(issue.id)
            ? `Marca lo que sea tu caso o elige “${none}”.`
            : issue.id === "usesSocialMedia"
            ? "Escribe al menos una red o marca que no usas."
            : issue.id === "countriesVisited"
              ? "Agrega un país o marca que no has salido de Colombia."
              : PARENT_NAME_FIELDS.has(issue.id) || (issue.id === "monthlyIncome" && !isStudent(merged))
              ? "Completa este dato."
              : issue.message;
      }
      setErrors(nextErrors);
      const first = document.getElementById(issues[0]!.id);
      first?.scrollIntoView({ block: "center" });
      first?.focus();
      return;
    }
    if (merged !== answers) setAnswers(merged);
    if (travelerId && canEdit) {
      await saveChain.current;
      const saved = await persist(merged);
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
              {steps.map((item) => (
                <span key={item.screen.id} className={stepIssues(item.fields, answers).length === 0 ? "on" : ""} />
              ))}
            </div>
            {current ? (
              <>
                <h1 className="ex-title">
                  {current.screen.id === "partner"
                    ? partnerTitle(answers)
                    : (workTitle(current.screen.id, answers) ??
                      tripTitle(current.screen.id, answers) ??
                      (confirming || !current.screen.confirm ? current.screen.titleEs : current.screen.formTitleEs))}
                </h1>
                {current.screen.noteEs ? <p className="ex-screen-note">{current.screen.noteEs}</p> : null}
                {/* Answers that arrive late would erase what the traveler just typed. */}
                {!loaded ? null : confirming ? (
                  <AnswerList fields={current.fields} labels={current.screen.labels} answers={screenAnswers(current.screen, current.fields, answers)} />
                ) : (
                  <ScreenFields
                    key={current.screen.id}
                    screen={current.screen}
                    fields={current.fields}
                    answers={answers}
                    errors={errors}
                    onPatch={updatePatch}
                    scanHref={current.screen.id === "passport" && !answers.passportNumber && !requestedViajero ? "/pasaporte" : undefined}
                  />
                )}
                {confirming && current.screen.id === "passport" && proposedIssueDate(answers) ? (
                  <p className="ex-screen-note after">Calculamos la fecha de expedición. Compárala con tu pasaporte.</p>
                ) : null}
              </>
            ) : (
              <h1 className="ex-title">{chapter.labelEs}</h1>
            )}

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
                <button type="button" className="ex-btn-back" onClick={goBack}>
                  Anterior
                </button>
              )}
              <button
                type="button"
                className="ex-btn-primary"
                disabled={!loaded}
                onClick={() => void goNext()}
              >
                {confirming ? "Está bien" : "Continuar"}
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

/** Answers as they will be saved: unchecked boxes become "no" and the issue date uses the proposal. */
function screenAnswers(screen: DossierScreen, fields: Ds160Field[], answers: Ds160Answers): Ds160Answers {
  const patch = impliedAnswers(screen, fields, answers);
  if (screen.id === "us-history" && !answers.beenToUs && answers.hadUsVisa === "no") patch.beenToUs = "no";
  const issueDate = screen.id === "passport" ? proposedIssueDate(answers) : null;
  if (issueDate) patch.passportIssueDate = issueDate;
  return Object.keys(patch).length > 0 ? { ...answers, ...withDerivedAnswers(answers, patch) } : answers;
}

/** Everything that follows from a change in another answer. */
function withDerivedAnswers(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  return withWorkAnswers(answers, withTripAnswers(answers, change));
}

function withSocialAnswer(answers: Ds160Answers, change: Ds160Answers): Ds160Answers {
  if (change.usesSocialMedia === "no") {
    return { ...change, ...Object.fromEntries(SOCIAL_FIELD_IDS.map((id) => [id, ""])) };
  }
  if (!SOCIAL_FIELD_IDS.some((id) => id in change)) return change;
  return { ...change, usesSocialMedia: socialMediaAnswer({ ...answers, ...change }) };
}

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
}: {
  screen: DossierScreen;
  fields: Ds160Field[];
  answers: Ds160Answers;
  errors: Record<string, string>;
  onPatch: (patch: Ds160Answers) => void;
  scanHref?: string;
}) {
  const hidden = new Set([...hiddenTripFields(screen.id, answers), ...hiddenFamilyFields(screen.id, answers), ...hiddenWorkFields(screen.id, answers)]);
  const labels = { ...screen.labels, ...workLabels(answers), ...tripLabels(answers) };
  const hints = { ...screen.hints, ...workHints(answers) };
  const labelled = fields
    .filter((field) => !hidden.has(field.id))
    .map((field) => ({
      ...field,
      labelEs:
        field.id === "stayName" && answers.stayType
          ? answers.stayType === "hotel"
            ? "Nombre del hotel"
            : "Nombres de la persona"
          : (labels[field.id] ?? field.labelEs),
      // Only a student may leave the income out.
      doesNotApply: field.id === "monthlyIncome" ? isStudent(answers) : field.doesNotApply,
      options:
        field.id === "contactSource"
          ? field.options
              ?.filter((option) => contactSourceAllowed(option.value, answers))
              .map((option) =>
                option.value === "other" && answers.stayType === "host" ? { ...option, labelEs: "Sí, otra persona" } : option,
              )
          : field.id === "usContactRelationship"
            ? field.options?.filter((option) => option.value !== "hotel")
            : field.options,
    }));
  const choice = choiceFor(screen.id, answers);
  const parent = parentForScreen(screen.id);
  const unknown = parent
    ? {
        labelEs: parent === "father" ? "No sé nada de mi papá" : "No sé nada de mi mamá",
        checked: isParentUnknown(parent, answers),
        patch: (checked: boolean) => parentUnknownAnswers(parent, checked),
      }
    : screen.id === "previous-workplace"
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

  const control = (field: Ds160Field) => (
    <FieldControl
      field={field}
      value={answers[field.id] || screen.defaults?.[field.id] || answers[field.id]}
      error={errors[field.id]}
      hint={hints[field.id]}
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
              <span>Entré sin visa</span>
            </label>
          ) : null}
        </>
      ) : null}
      {labelled.map((field) => {
        const group = placeGroupForField(field.id);
        if (group) return group.id !== "mailing" && group.countryId === field.id ? place(group) : null;
        const toggle = screen.toggles?.[field.id];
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
                <span>{toggle.labelEs}</span>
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
            {(field.type === "select" || field.type === "yesno") &&
            fields.length > 1 &&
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

type WizardStep = { screen: DossierScreen; fields: Ds160Field[] };

function wizardSteps(chapterId: string, fields: Ds160Field[]): WizardStep[] {
  return screensForChapter(chapterId)
    .map((screen) => ({ screen, fields: screen.fields.flatMap((id) => fields.filter((field) => field.id === id)) }))
    .filter((step) => step.fields.length > 0);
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
  onChange,
}: {
  field: Ds160Field;
  hint?: string;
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

  const dna = PARENT_NAME_FIELDS.has(field.id) ? null : field.doesNotKnow ? (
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
        onChange={onChange}
      />
    );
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
          placeholder={hint}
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
