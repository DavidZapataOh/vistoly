"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScanIcon } from "@/components/app/scanner-icons";
import { StepRail } from "@/components/app/visual-kit";
import { ScannerHeader } from "@/components/app/scanner-header";
import { draftSnapshot, readDraft, subscribeDraft, writeDraft, type ScanDraft } from "@/lib/scan/storage";
import { evaluateDiagnostic } from "@/lib/visa-engine/evaluate";
import { isScanComplete, parseScanAnswers } from "@/lib/visa-engine/parse-answers";
import "@/app/scanner.css";

export function ResultApp() {
  const snapshot = useSyncExternalStore(
    subscribeDraft,
    () => draftSnapshot(window.localStorage),
    () => draftSnapshot(null),
  );
  const draft = JSON.parse(snapshot) as ScanDraft;
  const complete = isScanComplete(draft.answers);
  const result = useMemo(() => evaluateDiagnostic(draft.answers), [draft.answers]);
  const [hydrating, setHydrating] = useState(true);

  useEffect(() => {
    if (complete) return;
    let cancelled = false;
    async function hydrate() {
      try {
        const response = await fetch("/api/scan/answers");
        if (!response.ok) return;
        const payload = (await response.json()) as { answers?: unknown };
        const answers = parseScanAnswers(payload.answers);
        if (!isScanComplete(answers) || cancelled) return;
        const current = readDraft(window.localStorage);
        writeDraft(window.localStorage, {
          ...current,
          answers,
          personalConsent: current.personalConsent ?? true,
        });
      } finally {
        if (!cancelled) setHydrating(false);
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [complete]);

  if (!complete && hydrating) {
    return (
      <main className="scan-shell">
        <ScannerHeader badge="Diagnóstico" actionLabel="Ir al escáner" actionHref="/escaner" />
        <section className="scan-empty">
          <h1 className="scan-q-title">Estamos cargando tu diagnóstico…</h1>
        </section>
      </main>
    );
  }

  if (!complete) {
    return (
      <main className="scan-shell">
        <ScannerHeader badge="Diagnóstico" actionLabel="Ir al escáner" actionHref="/escaner" />
        <section className="scan-empty">
          <h1 className="scan-q-title">Todavía no hay un diagnóstico completo</h1>
          <p>Responde las 9 preguntas del escáner para ver cómo leería tu perfil un cónsul.</p>
          <Link href="/escaner" className="scan-btn-primary">
            Empezar el diagnóstico
            <ScanIcon name="next" size={16} />
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="scan-shell">
      <ScannerHeader badge="Diagnóstico listo" actionLabel="Revisar respuestas" actionHref="/escaner" />
      <section className="scan-result-wrap">
        <div className="scan-result-grid">
          <div>
            <article className="scan-verdict-card">
              <span className={"scan-verdict-kicker" + (result.verdict.kickerTone === "solid" ? " solid" : "")}>
                {result.verdict.kicker}
              </span>
              <h1 className="scan-verdict-title">{result.verdict.title}</h1>
              <p className="scan-verdict-summary">{result.verdict.summary}</p>
              <div className="scan-profile-tags">
                {result.verdict.tags.map((tag) => (
                  <span key={tag} className="scan-profile-tag">
                    {tag}
                  </span>
                ))}
              </div>
            </article>

            <section className="scan-section-block">
              <h2 className="scan-section-heading">Cómo leería tu perfil un cónsul</h2>
              <div className="scan-pillars-list">
                {result.pillars.map((pillar) => (
                  <div key={pillar.id} className="scan-pillar-item">
                    <div className="scan-pillar-header">
                      <span className="scan-pillar-name">{pillar.name}</span>
                      <span className={"scan-status-pill " + pillar.status}>{pillar.label}</span>
                    </div>
                    <div className="scan-pillar-bar">
                      <div className={"scan-pillar-bar-fill " + pillar.status} />
                    </div>
                    <p className="scan-pillar-text">{pillar.text}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="scan-section-block">
              <h2 className="scan-section-heading">Qué podría preguntarte el cónsul y cómo dejarlo claro</h2>
              <div className="scan-qa-list">
                {result.questions.map((item) => (
                  <article key={item.question} className="scan-qa-card">
                    <p className="scan-qa-question">{item.question}</p>
                    <p className="scan-qa-why">{item.why}</p>
                    <p className="scan-qa-tip">
                      <strong>Cómo dejarlo claro:</strong> {item.tip}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          </div>

          <aside className="scan-cta-card">
            <h2 className="scan-cta-title">Convierte este diagnóstico en tu DS-160 listo</h2>
            <StepRail
              current="expediente"
              steps={[
                { id: "expediente", label: "Expediente", icon: "folder" },
                { id: "revision", label: "Revisión", icon: "review" },
                { id: "ds160", label: "DS-160", icon: "passport" },
              ]}
            />
            <ul className="scan-cta-list">
              <li>
                <ScanIcon name="check" size={17} />
                Copiloto DS-160 en español con traducción oficial al inglés
              </li>
              <li>
                <ScanIcon name="check" size={17} />
                Cruce de fechas, ingresos y arraigo antes de enviar
              </li>
              <li>
                <ScanIcon name="check" size={17} />
                Práctica de entrevista personalizada con tu propio formulario
              </li>
            </ul>
            <div className="scan-price-box">
              <div className="scan-price-main">
                <span className="scan-price-label">Servicio Vistoly</span>
                <span className="scan-price-amount">COP 199.000</span>
              </div>
              <p className="scan-price-fee-note">
                La tasa consular de USD 185 la pagas directamente en el portal oficial de la Embajada.
              </p>
            </div>
            <div className="scan-cta-stack">
              <Link href="/cuenta?next=/expediente" className="scan-btn-primary">
                Empezar mi trámite
                <ScanIcon name="next" size={16} />
              </Link>
              <Link href="/cuenta?next=/resultado" className="scan-btn-secondary">
                Guardar mi diagnóstico
              </Link>
            </div>
            <p className="scan-save-note">
              Solo al guardar o iniciar trámite te pediremos autorización de datos (Ley 1581).
            </p>
          </aside>
        </div>

        <footer className="scan-result-footer">
          <span>Servicio privado, no afiliado a la Embajada ni al Gobierno de EE. UU. Nadie puede garantizar una visa.</span>
          <span>La tasa consular de USD 185 se paga aparte.</span>
        </footer>
      </section>
    </main>
  );
}
