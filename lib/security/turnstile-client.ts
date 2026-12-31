export const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const TURNSTILE_CHECKOUT_ACTION = "checkout";
export const TURNSTILE_ACCOUNT_ACTION = "account";

export const TURNSTILE_PENDING_COPY = "Completa la verificación de seguridad para continuar.";
export const TURNSTILE_EXPIRED_COPY = "La verificación expiró. Complétala de nuevo.";
export const TURNSTILE_LOAD_FAILED_COPY =
  "No se pudo cargar la verificación de seguridad. Revisa tu conexión e inténtalo de nuevo.";
export const TURNSTILE_RETRY_COPY = "Reintentar verificación";
export const TURNSTILE_TIMEOUT_COPY = "La verificación tardó demasiado. Complétala de nuevo.";

export type TurnstileWidgetId = string;

export type TurnstileRenderOptions = {
  sitekey: string;
  action?: string;
  theme?: "auto" | "light" | "dark";
  size?: "normal" | "flexible" | "compact";
  language?: string;
  retry?: "auto" | "never";
  "retry-interval"?: number;
  "refresh-expired"?: "auto" | "manual" | "never";
  callback?: (token: string) => void;
  "error-callback"?: (errorCode?: string) => boolean | void;
  "expired-callback"?: () => void;
  "timeout-callback"?: () => void;
};

export type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => TurnstileWidgetId;
  reset: (widgetId?: TurnstileWidgetId) => void;
  remove: (widgetId?: TurnstileWidgetId) => void;
  getResponse: (widgetId?: TurnstileWidgetId) => string | undefined;
  isExpired: (widgetId?: TurnstileWidgetId) => boolean;
  ready?: (callback: () => void) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function readTurnstileApi(): TurnstileApi | null {
  if (typeof window === "undefined") return null;
  return window.turnstile ?? null;
}

export function reloadTurnstileScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (readTurnstileApi()) return Promise.resolve(true);

  document.querySelectorAll(`script[src="${TURNSTILE_SCRIPT_SRC}"]`).forEach((node) => {
    node.remove();
  });

  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(readTurnstileApi()));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}
