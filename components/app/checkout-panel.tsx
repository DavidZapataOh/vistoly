"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PersonalConsentField } from "@/components/app/personal-consent-field";
import { TurnstileWidget } from "@/components/app/turnstile-widget";
import {
  checkoutLoadFailureMessage,
  checkoutPayFailureMessage,
  readCheckoutServerError,
} from "@/lib/payments/checkout-errors";
import {
  CHECKOUT_RETURN_POLL_INTERVAL_MS,
  checkoutReturnPollAttempts,
  shouldPollCheckoutReturn,
} from "@/lib/payments/checkout-return";
import { quoteFromPeopleCount } from "@/lib/payments/pricing";
import type { PriceQuote, QuoteLine } from "@/lib/payments/types";
import { ensureAnonymousSession } from "@/lib/scan/session";
import { CONSENT_REQUIRED_COPY, saveDiagnosisToServer } from "@/lib/scan/save-diagnosis";
import { fetchPersonalConsentGranted } from "@/lib/scan/server-consent";

function formatCop(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
}

function serviceLines(quote: PriceQuote): QuoteLine[] {
  return quote.lines.filter((line) => {
    if (line.key === "tasa_consular") return false;
    if (line.key === "radar") return quote.radarTotalCop > 0;
    return true;
  });
}

function lineLabel(line: QuoteLine, people: number): string {
  if (line.key === "titular") {
    return people > 1 ? "Preparación del DS-160, titular" : "Preparación del DS-160";
  }
  if (line.key === "acompanante") return "Acompañante";
  if (line.key === "segundo_intento") return "Segundo intento, sin costo";
  if (line.key === "radar") return "Radar de citas, todo el grupo";
  return line.label;
}

type CheckoutResponse = {
  orderId: string;
  reference: string;
  amountCop: number;
  checkoutUrl: string | null;
  sandboxReady: boolean;
  quote?: PriceQuote;
  skipPayment?: boolean;
  redirectTo?: string;
  paid?: boolean;
};

export function CheckoutPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [needsConsent, setNeedsConsent] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [quote, setQuote] = useState<PriceQuote>(() => quoteFromPeopleCount({ groupId: "local", people: 1 }));
  const [status, setStatus] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [dossierBlocked, setDossierBlocked] = useState(false);
  const [paid, setPaid] = useState(false);
  const [withdrawalEligible, setWithdrawalEligible] = useState(false);
  const [withdrawalNote, setWithdrawalNote] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
  const turnstileRequired = Boolean(turnstileSiteKey);
  const lines = serviceLines(quote);
  const dueTodayCop = quote.serviceTotalCop;
  const freeSecondAttempt = dueTodayCop === 0 && quote.secondAttempt;

  useEffect(() => {
    let cancelled = false;
    void fetchPersonalConsentGranted().then((granted) => {
      if (!cancelled) setNeedsConsent(!granted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    const returningFromBold = shouldPollCheckoutReturn({
      order: searchParams.get("order"),
      ref: searchParams.get("ref"),
      paid: false,
    });
    const maxAttempts = checkoutReturnPollAttempts();

    async function loadState() {
      try {
        const response = await fetch("/api/checkout");
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          if (!cancelled && payload && typeof payload === "object" && "personalConsentGranted" in payload) {
            setNeedsConsent((payload as { personalConsentGranted?: unknown }).personalConsentGranted !== true);
          }
          const message = checkoutLoadFailureMessage(response.status, readCheckoutServerError(payload));
          if (!cancelled && message) setStatus(message);
          return false;
        }
        const state = payload as {
          ready?: boolean;
          paid?: boolean;
          withdrawalEligible?: boolean;
          quote?: PriceQuote;
          personalConsentGranted?: boolean;
        };
        if (cancelled) return false;
        if (typeof state.personalConsentGranted === "boolean") {
          setNeedsConsent(!state.personalConsentGranted);
        }
        if (state.ready === false) setDossierBlocked(true);
        setPaid(state.paid === true);
        setWithdrawalEligible(state.withdrawalEligible === true);
        if (state.quote) setQuote(state.quote);
        if (returningFromBold && state.paid !== true) {
          setStatus("Estamos confirmando tu pago. Si ya pagaste, esta página se actualiza en unos segundos.");
        }
        if (state.paid === true) {
          setStatus(null);
          return true;
        }
        return false;
      } catch {
        // Keep the public price breakdown when checkout state is unavailable.
        return false;
      }
    }

    void loadState();
    if (!returningFromBold) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      attempts += 1;
      void loadState().then((isPaid) => {
        if (cancelled) return;
        if (isPaid || attempts >= maxAttempts) {
          window.clearInterval(timer);
        }
      });
    }, CHECKOUT_RETURN_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [searchParams]);

  async function startPayment() {
    setStatus(null);
    if (needsConsent && !accepted) {
      setConsentError(CONSENT_REQUIRED_COPY);
      return;
    }

    if (turnstileRequired && !turnstileToken) {
      setStatus("Completa la verificación de seguridad para continuar.");
      return;
    }

    setPaying(true);
    setConsentError(null);
    try {
      if (needsConsent) {
        await ensureAnonymousSession();
        const saved = await saveDiagnosisToServer(window.localStorage);
        if (saved !== "saved") {
          setConsentError(
            saved === "upload_failed"
              ? "No pudimos guardar tus respuestas. Inténtalo de nuevo."
              : "No pudimos registrar tu autorización. Revisa tu conexión e inténtalo de nuevo.",
          );
          return;
        }
      }

      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160", turnstileToken }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        if (response.status === 409 && payload?.error === "dossier_not_ready") {
          setDossierBlocked(true);
          return;
        }
        if (response.status === 403 && payload?.error === "consent_required") {
          setNeedsConsent(true);
          setConsentError(CONSENT_REQUIRED_COPY);
          return;
        }
        setStatus(checkoutPayFailureMessage(response.status, readCheckoutServerError(payload)));
        if (turnstileRequired) setTurnstileReset((value) => value + 1);
        return;
      }
      const payload = (await response.json()) as CheckoutResponse;
      if (payload.skipPayment || payload.paid || payload.amountCop === 0) {
        router.push(payload.redirectTo || "/ds160");
        return;
      }
      if (!payload.checkoutUrl) {
        setStatus("No pudimos abrir el pago. Inténtalo de nuevo.");
        if (turnstileRequired) setTurnstileReset((value) => value + 1);
        return;
      }
      window.location.assign(payload.checkoutUrl);
    } catch {
      setStatus("No pudimos abrir el pago. Revisa tu conexión e inténtalo de nuevo.");
      if (turnstileRequired) setTurnstileReset((value) => value + 1);
    } finally {
      setPaying(false);
    }
  }

  const summary = (
    <section>
      <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em] md:text-[40px]">
        {paid ? "Ya pagaste" : "Pagas hoy"}
      </h1>
      {paid || freeSecondAttempt ? (
        <p className="mt-3 max-w-[36ch] text-[16px] leading-relaxed text-tinta-2">
          {paid ? "Este pago a Vistoly ya quedó registrado." : "El segundo intento no tiene costo de servicio."}
        </p>
      ) : null}

      <dl className="mt-8 grid gap-3">
        {lines.map((line, index) => (
          <div key={`${line.key}-${index}`} className="flex items-baseline justify-between gap-4">
            <dt className="text-[16px] text-tinta">{lineLabel(line, quote.people)}</dt>
            <dd className="font-mono text-[16px] tnum">{formatCop(line.amountCop ?? 0)}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 flex items-end justify-between gap-4 border-t-2 border-tinta pt-4">
        <span className="text-[16px] text-tinta">{paid ? "Pagaste" : "Total"}</span>
        <span className="display text-[40px] leading-none tracking-[-0.03em] tnum md:text-[48px]">
          {formatCop(dueTodayCop)}
        </span>
      </div>

      <div className="vk-fee-row">
        <span>
          Tasa de la Embajada:{" "}
          <b className="font-mono font-medium tnum">USD {quote.consularFeeUsd}</b>
          {quote.people > 1 ? ` (USD 185 × ${quote.people})` : " por persona"}. La pagas tú, aparte.
        </span>
      </div>
    </section>
  );

  const notes = (
    <div className="mt-5 grid gap-2 text-[16px] leading-relaxed text-tinta-2">
      {paid ? null : (
        <div>
          <p>Pagas con PSE, Nequi, Bancolombia o tarjeta.</p>
          <div className="vk-pay-marks" aria-hidden="true">
            <span>PSE</span>
            <span>Nequi</span>
            <span>Bancolombia</span>
            <span>Tarjeta</span>
          </div>
        </div>
      )}
      <p>Nadie puede garantizar una visa.</p>
      <p>
        Después del pago, tienes 5 días hábiles para retractarte si aún no generaste el DS-160 final.{" "}
        <Link href="/terminos" className="font-medium text-petroleo underline underline-offset-2">
          Ver términos
        </Link>
      </p>
    </div>
  );

  if (paid) {
    return (
      <div className="mx-auto max-w-[560px]">
        {summary}
        {withdrawalNote ? (
          <p role="status" className="mt-4 text-[16px] text-tinta-2">
            {withdrawalNote}
          </p>
        ) : null}
        <Link
          href="/ds160"
          className="mt-8 inline-flex min-h-[52px] w-full items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel"
        >
          Continuar al DS-160
        </Link>
        {withdrawalEligible ? (
          <button
            type="button"
            className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] border border-petroleo px-5 text-[16px] font-semibold text-petroleo"
            onClick={() => {
              void (async () => {
                const response = await fetch("/api/checkout/withdrawal", { method: "POST" });
                setWithdrawalNote(
                  response.ok
                    ? "Registramos tu solicitud de retracto para procesar la devolución."
                    : "El retracto ya no está disponible para este pago.",
                );
              })();
            }}
          >
            Solicitar retracto
          </button>
        ) : null}
        {notes}
      </div>
    );
  }

  return (
    <div className="grid gap-10 md:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)] md:items-start md:gap-14">
      {summary}

      <section className="md:sticky md:top-8">
        {dossierBlocked ? (
          <div>
            <p className="text-[18px] font-medium text-tinta">El expediente todavía no está listo para pagar</p>
            <p className="mt-2 text-[16px] leading-relaxed text-tinta-2">
              Cada persona del grupo debe terminar la revisión del DS-160.
            </p>
            <Link
              href="/expediente/revision"
              className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel"
            >
              Terminar la revisión
            </Link>
            {notes}
          </div>
        ) : (
          <>
            {needsConsent ? (
              <PersonalConsentField
                id="checkout-datos-personales"
                checked={accepted}
                onChange={(next) => {
                  setAccepted(next);
                  if (next) setConsentError(null);
                }}
                error={consentError}
              />
            ) : null}

            {turnstileRequired ? (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                resetNonce={turnstileReset}
                onTokenChange={setTurnstileToken}
              />
            ) : null}

            {status ? (
              <p role="status" className="mt-4 text-[16px] text-tinta-2">
                {status}
              </p>
            ) : null}

            <button
              type="button"
              onClick={() => void startPayment()}
              disabled={paying || (turnstileRequired && !turnstileToken)}
              className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel disabled:opacity-50"
            >
              {paying
                ? freeSecondAttempt
                  ? "Activando el segundo intento…"
                  : "Abriendo el pago…"
                : freeSecondAttempt
                  ? "Continuar al DS-160"
                  : `Pagar ${formatCop(dueTodayCop)}`}
            </button>
            {notes}
          </>
        )}
      </section>
    </div>
  );
}
