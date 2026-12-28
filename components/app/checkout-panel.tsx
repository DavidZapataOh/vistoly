"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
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
import type { PriceQuote } from "@/lib/payments/types";
import { ensureAnonymousSession } from "@/lib/scan/session";
import { CONSENT_REQUIRED_COPY, saveDiagnosisToServer } from "@/lib/scan/save-diagnosis";
import { draftSnapshot, subscribeDraft, type ScanDraft } from "@/lib/scan/storage";

function formatCop(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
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
  const snapshot = useSyncExternalStore(
    subscribeDraft,
    () => draftSnapshot(window.localStorage),
    () => draftSnapshot(null),
  );
  const draft = JSON.parse(snapshot) as ScanDraft;
  const needsConsent = draft.personalConsent !== true;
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
        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          const message = checkoutLoadFailureMessage(response.status, readCheckoutServerError(payload));
          if (!cancelled && message) setStatus(message);
          return false;
        }
        const state = (await response.json()) as {
          ready?: boolean;
          paid?: boolean;
          withdrawalEligible?: boolean;
          quote?: PriceQuote;
        };
        if (cancelled) return false;
        if (state.ready === false) setDossierBlocked(true);
        setPaid(state.paid === true);
        setWithdrawalEligible(state.withdrawalEligible === true);
        if (state.quote) setQuote(state.quote);
        if (returningFromBold && state.paid !== true) {
          setStatus("Estamos confirmando tu pago con Bold. Si ya pagaste, esta página se actualizará en unos segundos.");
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

  async function payWithBold() {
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
        setStatus(checkoutPayFailureMessage(response.status, readCheckoutServerError(payload)));
        if (turnstileRequired) setTurnstileReset((value) => value + 1);
        return;
      }
      const payload = (await response.json()) as CheckoutResponse;
      if (payload.skipPayment || payload.amountCop === 0) {
        router.push(payload.redirectTo || "/ds160");
        return;
      }
      if (!payload.checkoutUrl) {
        setStatus("El checkout queda listo cuando el servidor genera el link de Bold. El monto siempre lo calcula el servidor.");
        if (turnstileRequired) setTurnstileReset((value) => value + 1);
        return;
      }
      window.location.assign(payload.checkoutUrl);
    } catch {
      setStatus("Puedes revisar el desglose. El pago en línea no está disponible en este entorno.");
      if (turnstileRequired) setTurnstileReset((value) => value + 1);
    } finally {
      setPaying(false);
    }
  }

  return (
    <section className="rounded-[22px] border border-linea bg-blanco p-5 md:p-7">
      <h1 className="text-[32px] leading-[1.05] tracking-[-0.03em]">Tu pago a Vistoly</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-tinta-2">
        Pagas el acceso a la plataforma tecnológica de autoservicio en la nube. La tasa consular se
        paga aparte, directo a la Embajada.
      </p>

      <dl className="mt-6 grid gap-3">
        {quote.lines
          .filter((line) => line.key !== "tasa_consular" && line.key !== "radar")
          .map((line) => (
            <div key={line.key + line.label} className="flex items-baseline justify-between gap-4 border-t border-linea pt-3">
              <dt className="text-[15px] text-tinta">{line.label}</dt>
              <dd className="font-mono text-[15px] tnum">{formatCop(line.amountCop ?? 0)}</dd>
            </div>
          ))}
      </dl>

      <div className="mt-6 flex items-end justify-between gap-4 border-t-2 border-tinta pt-4">
        <span className="text-[15px] text-tinta-2">Total a Vistoly</span>
        <span className="display text-[36px] leading-none tracking-[-0.03em] tnum">
          {formatCop(quote.serviceTotalCop)}
        </span>
      </div>

      <p className="mt-5 rounded-[14px] bg-mango-100 px-4 py-3 text-[15px] leading-snug text-tinta">
        Adelantar cita: {formatCop(quote.radarFeeCop)} por grupo, solo si se confirma una cita más
        cercana. No se cobra ahora.
      </p>

      <p className="mt-4 border-y border-linea py-4 text-[15px] leading-relaxed">
        Tasa consular: <b className="font-mono font-medium tnum">USD {quote.consularFeeUsd}</b> (USD
        185 × {quote.people}). La pagas tú, directo en el portal oficial. Nunca pasa por nosotros.
      </p>

      <p className="mt-4 text-[15px] leading-relaxed text-tinta-2">
        Medios de pago con Bold: PSE, Nequi, Botón Bancolombia y tarjetas Visa/Mastercard.
        El servicio es una plataforma SaaS excluida de IVA. Nadie puede garantizar una visa.
      </p>

      <p className="mt-4 rounded-[14px] border border-linea bg-niebla px-4 py-3 text-[15px] leading-relaxed text-tinta">
        Tienes derecho de retracto dentro de los 5 días hábiles siguientes al pago, siempre que aún no
        hayas generado el PDF final de verificación del DS-160.
      </p>

      {dossierBlocked ? (
        <div className="mt-5 rounded-[14px] border border-linea bg-papel px-4 py-4">
          <p className="text-[16px] font-medium text-tinta">El expediente todavía no está listo para pagar</p>
          <p className="mt-2 text-[15px] leading-relaxed text-tinta-2">
            Cada persona del grupo debe tener el DS-160 validado antes del cobro.
          </p>
          <Link
            href="/expediente/revision"
            className="mt-4 inline-flex min-h-[48px] items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel"
          >
            Terminar la revisión
          </Link>
        </div>
      ) : null}

      {status ? (
        <p role="status" className="mt-4 text-[15px] text-tinta-2">
          {status}
        </p>
      ) : null}

      {withdrawalNote ? (
        <p role="status" className="mt-4 text-[15px] text-tinta-2">
          {withdrawalNote}
        </p>
      ) : null}

      {paid && withdrawalEligible ? (
        <button
          type="button"
          className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] border border-petroleo px-5 text-[16px] font-semibold text-petroleo"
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

      {needsConsent && !dossierBlocked ? (
        <div className="mt-6">
          <PersonalConsentField
            id="checkout-datos-personales"
            checked={accepted}
            onChange={(next) => {
              setAccepted(next);
              if (next) setConsentError(null);
            }}
            error={consentError}
          />
        </div>
      ) : null}

      {turnstileRequired && !dossierBlocked ? (
        <TurnstileWidget
          siteKey={turnstileSiteKey}
          resetNonce={turnstileReset}
          onTokenChange={setTurnstileToken}
        />
      ) : null}

      {dossierBlocked ? null : (
        <button
          type="button"
          onClick={() => void payWithBold()}
          disabled={paying || (turnstileRequired && !turnstileToken)}
          className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center rounded-[12px] bg-petroleo px-5 text-[16px] font-semibold text-papel disabled:opacity-50"
        >
          {paying
            ? quote.serviceTotalCop === 0
              ? "Activando el segundo intento…"
              : "Abriendo el pago…"
            : quote.serviceTotalCop === 0
              ? "Continuar al DS-160"
              : "Pagar con Bold"}
        </button>
      )}
    </section>
  );
}
