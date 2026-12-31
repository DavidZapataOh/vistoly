"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExpedienteShell } from "@/components/app/expediente-shell";
import { VkIcon } from "@/components/app/visual-kit";
import { PersonalConsentField } from "@/components/app/personal-consent-field";
import { ensureAnonymousSession } from "@/lib/scan/session";
import { CONSENT_REQUIRED_COPY, recordPersonalDataConsent } from "@/lib/scan/save-diagnosis";
import { fetchPersonalConsentGranted } from "@/lib/scan/server-consent";
import "@/app/(app)/expediente/expediente.css";

export function InviteAcceptApp({ token }: { token: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "auth">("loading");
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [privacyCopy, setPrivacyCopy] = useState(
    "Tus respuestas y pasaporte son privados; el titular del grupo solo ve tu porcentaje de avance",
  );
  const [busy, setBusy] = useState(false);
  const [needsConsent, setNeedsConsent] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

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

      const session = await fetch("/api/consent");
      if (session.status === 401) {
        setStatus("auth");
        return;
      }
      const granted = session.ok ? await fetchPersonalConsentGranted() : false;
      if (!cancelled) {
        setNeedsConsent(!granted);
        setStatus("ready");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function accept() {
    setError(null);
    if (needsConsent && !accepted) {
      setConsentError(CONSENT_REQUIRED_COPY);
      return;
    }
    setBusy(true);
    setConsentError(null);
    try {
      if (needsConsent) {
        await ensureAnonymousSession();
        const recorded = await recordPersonalDataConsent();
        if (!recorded) {
          setConsentError("No pudimos registrar tu autorización. Revisa tu conexión e inténtalo de nuevo.");
          return;
        }
      }
      const response = await fetch("/api/groups/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await response.json()) as { error?: string; redirectTo?: string };
      if (response.status === 401) {
        setStatus("auth");
        return;
      }
      if (response.status === 403 && data.error === "consent_required") {
        setNeedsConsent(true);
        setConsentError(CONSENT_REQUIRED_COPY);
        return;
      }
      if (!response.ok) {
        setError(data.error ?? "No se pudo aceptar la invitación.");
        return;
      }
      window.location.href = data.redirectTo ?? "/expediente";
    } finally {
      setBusy(false);
    }
  }

  return (
    <ExpedienteShell badge="Invitación privada" progress={20} exitHref="/">
      <main className="ex-wrap-wide">
        <h1 className="ex-title">Te invitaron a un grupo familiar</h1>
        {label ? <p className="ex-subtitle">Te identificaron como {label}.</p> : null}

        <div className="ex-panel ex-invite-card">
          <ul className="vk-chips">
            <li className="vk-chip">
              <VkIcon name="account" size={14} />
              Tu cuenta
            </li>
            <li className="vk-chip">
              <VkIcon name="lock" size={14} />
              Respuestas privadas
            </li>
          </ul>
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
              {needsConsent ? (
                <PersonalConsentField
                  id="invite-datos-personales"
                  checked={accepted}
                  onChange={(next) => {
                    setAccepted(next);
                    if (next) setConsentError(null);
                  }}
                  error={consentError}
                />
              ) : null}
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
