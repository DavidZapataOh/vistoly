"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useMemo, useState } from "react";
import { GoogleMark } from "@/components/app/google-mark";
import { PersonalConsentField } from "@/components/app/personal-consent-field";
import {
  GOOGLE_OPEN_FAILED_COPY,
  markDiagnosisRestorePending,
  startGoogleSignIn,
} from "@/lib/auth/google-sign-in";
import { continuesPaidJourney } from "@/lib/auth/journey";
import { sanitizeNextPath } from "@/lib/auth/next-path";
import { ensureAnonymousSession } from "@/lib/scan/session";
import { CONSENT_REQUIRED_COPY, saveDiagnosisToServer } from "@/lib/scan/save-diagnosis";
import { createClient } from "@/lib/supabase/browser";

type AccountFormProps = {
  errorCode: string | null;
  nextPath: string;
  permanentAccount?: boolean;
  consentGranted?: boolean;
};

function errorCopy(code: string | null): string | null {
  if (code === "expired") {
    return "Ese enlace ya venció. Pide uno nuevo y te llega otro correo.";
  }
  if (code === "invalid" || code === "missing") {
    return "No pudimos abrir ese enlace. Pide uno nuevo para guardar tu progreso.";
  }
  if (code === "google") {
    return GOOGLE_OPEN_FAILED_COPY;
  }
  return null;
}

function saveFailureCopy(result: "consent_failed" | "upload_failed"): string {
  if (result === "upload_failed") {
    return "No pudimos guardar tus respuestas. Inténtalo de nuevo.";
  }
  return "No pudimos registrar tu autorización. Revisa tu conexión e inténtalo de nuevo.";
}

export function AccountForm({
  errorCode,
  nextPath,
  permanentAccount = false,
  consentGranted = false,
}: AccountFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [accepted, setAccepted] = useState(consentGranted);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState<string | null>(errorCopy(errorCode));
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const continueHref = useMemo(() => sanitizeNextPath(nextPath), [nextPath]);
  const journey = continuesPaidJourney(continueHref);
  const skipHref = journey ? "/resultado" : continueHref;
  const resendLink = errorCode === "expired" || errorCode === "invalid" || errorCode === "missing";
  const primaryLabel = resendLink
    ? "Pedir otro enlace"
    : journey
      ? "Continuar a mi expediente"
      : "Guardar mi diagnóstico";

  const redirectTo = useMemo(() => {
    if (typeof window === "undefined") return "";
    const next = sanitizeNextPath(nextPath, window.location.origin);
    return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
  }, [nextPath]);

  function requireConsent(): boolean {
    if (consentGranted || accepted) {
      setConsentError(null);
      return true;
    }
    setConsentError(CONSENT_REQUIRED_COPY);
    return false;
  }

  async function authorizeDiagnosis(): Promise<boolean> {
    await ensureAnonymousSession();
    if (consentGranted) return true;
    const result = await saveDiagnosisToServer(window.localStorage);
    if (result === "saved") return true;
    setStatus("error");
    setMessage(saveFailureCopy(result));
    return false;
  }

  async function continueAfterConsent() {
    setStatus("sending");
    setMessage(null);
    const authorized = await authorizeDiagnosis();
    if (!authorized) return;
    router.push(continueHref);
  }

  async function sendMagicLink(event?: FormEvent) {
    event?.preventDefault();
    if (!requireConsent()) return;

    if (!email.trim()) {
      if (permanentAccount && journey) {
        await continueAfterConsent();
        return;
      }
      setStatus("error");
      setMessage("Escribe tu correo para enviarte el enlace.");
      return;
    }

    setStatus("sending");
    setMessage(null);
    const authorized = await authorizeDiagnosis();
    if (!authorized) return;

    if (!configured) {
      if (journey) {
        router.push(continueHref);
        return;
      }
      setStatus("sent");
      setMessage(
        "Registramos tu autorización. Tus respuestas quedan listas para tu cuenta. El enlace por correo todavía no está configurado en este entorno.",
      );
      return;
    }

    try {
      const supabase = createClient();
      const { data: claims } = await supabase.auth.getClaims();
      const isAnonymous = claims?.claims?.is_anonymous === true;

      if (isAnonymous) {
        const { error } = await supabase.auth.updateUser(
          { email: email.trim() },
          { emailRedirectTo: redirectTo },
        );
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
        });
        if (error) throw error;
      }

      setStatus("sent");
      setMessage("Te enviamos un enlace al correo. Ábrelo en este mismo teléfono para no perder el progreso.");
    } catch {
      setStatus("error");
      setMessage("No pudimos enviar el enlace. Revisa el correo e inténtalo de nuevo.");
    }
  }

  async function continueWithGoogle() {
    if (!requireConsent()) return;
    setStatus("sending");
    setMessage(null);
    const authorized = await authorizeDiagnosis();
    if (!authorized) return;

    if (!configured) {
      if (journey) {
        router.push(continueHref);
        return;
      }
      setStatus("sent");
      setMessage(
        "Registramos tu autorización. Tus respuestas quedan listas para tu cuenta. El acceso con Google todavía no está configurado en este entorno.",
      );
      return;
    }

    try {
      const supabase = createClient();
      const { data: claims } = await supabase.auth.getClaims();
      markDiagnosisRestorePending(window.sessionStorage);
      const { error } = await startGoogleSignIn(supabase, {
        redirectTo,
        isAnonymous: claims?.claims?.is_anonymous === true,
      });
      if (error) throw error;
    } catch {
      setStatus("error");
      setMessage(GOOGLE_OPEN_FAILED_COPY);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[440px]">
      {message ? (
        <p
          role="status"
          className={
            "mb-5 rounded-[14px] border px-4 py-3 text-[15px] leading-snug " +
            (status === "sent"
              ? "border-petroleo/20 bg-petroleo-100 text-tinta"
              : "border-alerta/30 bg-mango-100 text-tinta")
          }
        >
          {message}
        </p>
      ) : null}

      <form onSubmit={sendMagicLink} className="grid gap-3">
        <label className="text-[15px] font-medium text-tinta" htmlFor="cuenta-email">
          Tu correo
        </label>
        <input
          id="cuenta-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="min-h-[52px] rounded-[12px] border border-linea bg-blanco px-4 text-[16px] text-tinta placeholder:text-tinta-2"
          placeholder="laura@correo.com"
        />
        {consentGranted ? (
          <p className="text-[15px] leading-snug text-tinta-2">
            Tu autorización para guardar respuestas y diagnóstico ya está registrada. Falta entrar a tu
            cuenta.
          </p>
        ) : (
          <PersonalConsentField
            id="cuenta-datos-personales"
            checked={accepted}
            onChange={(next) => {
              setAccepted(next);
              if (next) setConsentError(null);
            }}
            error={consentError}
          />
        )}
        <button
          type="submit"
          disabled={status === "sending"}
          className="inline-flex min-h-[52px] items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel disabled:opacity-60"
        >
          {status === "sending" ? "Guardando…" : primaryLabel}
        </button>
      </form>

      <div className="my-6 flex items-center gap-3 text-[13px] text-tinta-2">
        <span className="h-px flex-1 bg-linea" />
        o
        <span className="h-px flex-1 bg-linea" />
      </div>

      <button
        type="button"
        onClick={() => void continueWithGoogle()}
        disabled={status === "sending"}
        className="inline-flex min-h-[52px] w-full items-center justify-center gap-3 rounded-[12px] border border-linea bg-blanco px-5 text-[16px] font-semibold text-tinta disabled:opacity-60"
      >
        <GoogleMark />
        Continuar con Google
      </button>

      <Link
        href={skipHref}
        className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center text-[15px] font-medium text-petroleo underline underline-offset-4"
      >
        Seguir sin guardar
      </Link>
    </div>
  );
}
