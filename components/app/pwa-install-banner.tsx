"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import "@/app/pwa.css";

const DISMISS_KEY = "vistoly.pwa.install.dismissedAt";
const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const media = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return media || iosStandalone;
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const webkit = /WebKit/.test(ua);
  const criOS = /CriOS|FxiOS|EdgiOS/.test(ua);
  return iOS && webkit && !criOS;
}

function wasDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const dismissedAt = Number(raw);
    if (!Number.isFinite(dismissedAt)) return false;
    return Date.now() - dismissedAt < DISMISS_MS;
  } catch {
    return false;
  }
}

function rememberDismiss(): void {
  try {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // Ignore quota or private-mode storage failures.
  }
}

function subscribeNoop() {
  return () => undefined;
}

function iosInstallHintVisible(): boolean {
  return isIosSafari() && !isStandaloneDisplay() && !wasDismissedRecently();
}

export function PwaInstallBanner() {
  const pathname = usePathname();
  const iosHint = useSyncExternalStore(subscribeNoop, iosInstallHintVisible, () => false);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    function onPrompt(event: Event) {
      event.preventDefault();
      if (isStandaloneDisplay() || wasDismissedRecently()) return;
      setDeferred(event as BeforeInstallPromptEvent);
    }

    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const visible = pathname !== "/offline" && !dismissed && (iosHint || Boolean(deferred));

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("pwa-install-open", visible);
    return () => root.classList.remove("pwa-install-open");
  }, [visible]);

  if (!visible) return null;

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice.catch(() => undefined);
    setDeferred(null);
  }

  function dismiss() {
    rememberDismiss();
    setDismissed(true);
    setDeferred(null);
  }

  return (
    <>
      <div className="pwa-install-spacer" aria-hidden="true" />
      <aside className={iosHint ? "pwa-install pwa-install-ios" : "pwa-install"} role="dialog" aria-labelledby="pwa-install-title">
        <p className="pwa-install-kicker">Pantalla de inicio</p>
        <h2 id="pwa-install-title">Instala Vistoly</h2>
        {iosHint ? (
          <p>Toca Compartir y luego Agregar a inicio. Así vuelves al diagnóstico más rápido.</p>
        ) : (
          <p>Ábrela desde tu pantalla de inicio para continuar el diagnóstico sin buscar el navegador.</p>
        )}
        <div className="pwa-install-actions">
          {deferred ? (
            <button type="button" className="pwa-install-accept" onClick={() => void install()}>
              Instalar
            </button>
          ) : null}
          <button type="button" className="pwa-install-dismiss" onClick={dismiss}>
            Ahora no
          </button>
        </div>
      </aside>
    </>
  );
}
