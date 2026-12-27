"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import "@/app/(app)/expediente/expediente.css";

export function InviteAcceptApp({ token }: { token: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "auth">("loading");
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [privacyCopy, setPrivacyCopy] = useState(
    "Tus respuestas y pasaporte son privados; el titular del grupo solo ve tu porcentaje de avance",
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const preview = await fetch(`/api/groups/invites/accept?token=${encodeURIComponent(token)}`);
      const previewBody = (await preview.json()) as { error?: string; invitedLabel?: string | null; privacyCopy?: string };
      if (cancelled) return;
      if (!preview.ok) {
        setStatus("error");
        setError(previewBody.error ?? "Esta invitación no está disponible.");
        return;
      }
      setLabel(previewBody.invitedLabel ?? null);
      if (previewBody.privacyCopy) setPrivacyCopy(previewBody.privacyCopy);

      const session = await fetch("/api/grupo");
      if (session.status === 401) {
        setStatus("auth");
        return;
      }
      setStatus("ready");
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function accept() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/groups/invites/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const data = (await response.json()) as { error?: string; redirectTo?: string };
    setBusy(false);
    if (response.status === 401) {
      setStatus("auth");
      return;
    }
    if (!response.ok) {
      setError(data.error ?? "No se pudo aceptar la invitación.");
      return;
    }
    window.location.href = data.redirectTo ?? "/expediente";
  }

  return (
    <ExpedienteShell badge="Invitación privada" progress={20} exitHref="/">
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Te invitaron a un grupo familiar</h1>
        <p className="ex-subtitle">
          {label ? `El titular te identificó como ${label}. ` : null}
          Entras con tu propia cuenta y completas tu DS-160 en privado.
        </p>

        <div className="ex-panel ex-invite-card">
          <p className="ex-session-note">{privacyCopy}.</p>
          {status === "loading" ? <p className="ex-pay-text">Revisando la invitación…</p> : null}
          {status === "error" ? (
            <>
              <p className="ex-pay-block">{error}</p>
              <div className="ex-nav-actions">
                <Link href={`/cuenta?next=${encodeURIComponent(`/grupo/invitacion/${token}`)}`} className="ex-btn-primary">
                  Entrar para aceptar
                </Link>
              </div>
            </>
          ) : null}
          {status === "auth" ? (
            <div className="ex-nav-actions">
              <Link href={`/cuenta?next=${encodeURIComponent(`/grupo/invitacion/${token}`)}`} className="ex-btn-primary">
                Entrar para aceptar
              </Link>
            </div>
          ) : null}
          {status === "ready" ? (
            <div className="ex-nav-actions">
              <button type="button" className="ex-btn-primary" disabled={busy} onClick={() => void accept()}>
                Aceptar e ir a mi expediente
              </button>
            </div>
          ) : null}
          {error && status === "ready" ? <p className="ex-pay-block">{error}</p> : null}
        </div>
      </main>
    </ExpedienteShell>
  );
}
