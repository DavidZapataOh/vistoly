"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import {
  TURNSTILE_CHECKOUT_ACTION,
  TURNSTILE_EXPIRED_COPY,
  TURNSTILE_LOAD_FAILED_COPY,
  TURNSTILE_PENDING_COPY,
  TURNSTILE_RETRY_COPY,
  TURNSTILE_SCRIPT_SRC,
  TURNSTILE_TIMEOUT_COPY,
  readTurnstileApi,
  reloadTurnstileScript,
  type TurnstileWidgetId,
} from "@/lib/security/turnstile-client";

type TurnstileWidgetProps = {
  siteKey: string;
  action?: string;
  resetNonce?: number;
  onTokenChange: (token: string | null) => void;
};

type WidgetStatus = "loading" | "ready" | "expired" | "timeout" | "error";

export function TurnstileWidget({
  siteKey,
  action = TURNSTILE_CHECKOUT_ACTION,
  resetNonce = 0,
  onTokenChange,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<TurnstileWidgetId | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const [scriptReady, setScriptReady] = useState(false);
  const [status, setStatus] = useState<WidgetStatus>("loading");
  const [retryNonce, setRetryNonce] = useState(0);
  const [scriptNonce, setScriptNonce] = useState(0);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (scriptReady) return;
    const timer = window.setTimeout(() => {
      if (readTurnstileApi()) {
        setScriptReady(true);
        return;
      }
      setStatus("error");
      onTokenChangeRef.current(null);
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [scriptNonce, scriptReady]);

  useEffect(() => {
    const container = containerRef.current;
    if (!scriptReady || !container) return;

    const api = readTurnstileApi();
    if (!api) {
      const timer = window.setTimeout(() => {
        setStatus("error");
        onTokenChangeRef.current(null);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;

    function clearWidget() {
      const currentApi = readTurnstileApi();
      const widgetId = widgetIdRef.current;
      widgetIdRef.current = null;
      if (!currentApi || widgetId === null) return;
      try {
        currentApi.remove(widgetId);
      } catch {
        // The widget may already be gone after a hydration recovery or route change.
      }
    }

    function renderWidget() {
      if (cancelled || !containerRef.current) return;
      const currentApi = readTurnstileApi();
      if (!currentApi) {
        setStatus("error");
        onTokenChangeRef.current(null);
        return;
      }

      clearWidget();
      containerRef.current.replaceChildren();
      setStatus("loading");
      onTokenChangeRef.current(null);

      try {
        widgetIdRef.current = currentApi.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: "light",
          size: "flexible",
          language: "es",
          retry: "auto",
          "refresh-expired": "auto",
          callback: (token: string) => {
            if (cancelled) return;
            setStatus("ready");
            onTokenChangeRef.current(token);
          },
          "expired-callback": () => {
            if (cancelled) return;
            setStatus("expired");
            onTokenChangeRef.current(null);
          },
          "timeout-callback": () => {
            if (cancelled) return;
            setStatus("timeout");
            onTokenChangeRef.current(null);
          },
          "error-callback": () => {
            if (cancelled) return true;
            setStatus("error");
            onTokenChangeRef.current(null);
            // Let Turnstile keep its automatic retry for transient failures.
            return false;
          },
        });
      } catch {
        setStatus("error");
        onTokenChangeRef.current(null);
      }
    }

    // Next.js Script loads api.js asynchronously. Cloudflare rejects
    // turnstile.ready() in that case, so render only after onReady.
    renderWidget();

    return () => {
      cancelled = true;
      clearWidget();
      onTokenChangeRef.current(null);
    };
  }, [action, resetNonce, retryNonce, scriptReady, siteKey]);

  const message =
    status === "expired"
      ? TURNSTILE_EXPIRED_COPY
      : status === "timeout"
        ? TURNSTILE_TIMEOUT_COPY
        : status === "error"
          ? TURNSTILE_LOAD_FAILED_COPY
          : status === "loading"
            ? TURNSTILE_PENDING_COPY
            : null;

  return (
    <div className="mt-6">
      <Script
        key={scriptNonce}
        src={TURNSTILE_SCRIPT_SRC}
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() => {
          setScriptReady(false);
          setStatus("error");
          onTokenChange(null);
        }}
      />
      <div ref={containerRef} className="min-h-[65px]" />
      {message ? (
        <p role="status" className="mt-3 text-[15px] leading-relaxed text-tinta-2">
          {message}
        </p>
      ) : null}
      {status === "error" || status === "timeout" ? (
        <button
          type="button"
          className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] border border-petroleo px-5 text-[16px] font-semibold text-petroleo"
          onClick={() => {
            setStatus("loading");
            onTokenChange(null);
            if (readTurnstileApi()) {
              setScriptReady(true);
              setRetryNonce((value) => value + 1);
              return;
            }
            setScriptReady(false);
            setScriptNonce((value) => value + 1);
            void reloadTurnstileScript().then((loaded) => {
              if (!loaded) {
                setStatus("error");
                onTokenChange(null);
                return;
              }
              setScriptReady(true);
            });
          }}
        >
          {TURNSTILE_RETRY_COPY}
        </button>
      ) : null}
    </div>
  );
}
