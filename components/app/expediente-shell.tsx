"use client";

import Link from "next/link";
import { Encaje } from "@/components/marketing/shared";

export function ExpedienteShell({
  badge,
  progress,
  autosave,
  exitHref = "/expediente",
  onExit,
  children,
}: {
  badge: string;
  progress: number;
  autosave?: "idle" | "saving" | "saved" | null;
  exitHref?: string;
  onExit?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="ex-shell">
      <header className="ex-topbar">
        <div className="ex-topbar-inner">
          <Link href="/" className="ex-brand" aria-label="Vistoly, inicio">
            <Encaje size={28} />
            <span className="ex-brand-name">Vistoly</span>
          </Link>
          <div className="ex-topbar-meta">
            <span className="ex-step-badge">{badge}</span>
            {autosave ? (
              <span className={`ex-autosave${autosave === "saving" ? " saving" : ""}`}>
                <span className="dot" />
                {autosave === "saving" ? (
                  "Guardando…"
                ) : (
                  <span>
                    Guardado<span className="ex-autosave-detail"> automático</span>
                  </span>
                )}
              </span>
            ) : null}
            {onExit ? (
              <button type="button" className="ex-exit" onClick={onExit}>
                Guardar y salir
              </button>
            ) : (
              <Link href={exitHref} className="ex-exit">
                Guardar y salir
              </Link>
            )}
          </div>
        </div>
        <div
          className="ex-progress-rail"
          role="progressbar"
          aria-label="Avance del expediente"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-valuetext={`${progress}%`}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
      </header>
      {children}
    </div>
  );
}

export function formatCop(amount: number): string {
  return `COP ${amount.toLocaleString("es-CO").replace(/,/g, ".")}`;
}
