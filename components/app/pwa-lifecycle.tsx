"use client";

import { useReportWebVitals } from "next/web-vitals";
import { useEffect } from "react";
import { reportSafeError, reportWebVital } from "@/lib/observability/scrub";

function shouldRegisterServiceWorker(): boolean {
  if (typeof window === "undefined") return false;
  if (!("serviceWorker" in navigator)) return false;
  if (process.env.NODE_ENV === "production") return true;
  return process.env.NEXT_PUBLIC_ENABLE_SW === "true";
}

export function PwaLifecycle() {
  useReportWebVitals((metric) => {
    reportWebVital(metric);
  });

  useEffect(() => {
    function onError(event: ErrorEvent) {
      reportSafeError(event.error ?? event.message);
    }
    function onRejection(event: PromiseRejectionEvent) {
      reportSafeError(event.reason);
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    if (shouldRegisterServiceWorker()) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
        reportSafeError(error, { stage: "sw-register" });
      });
    }

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
