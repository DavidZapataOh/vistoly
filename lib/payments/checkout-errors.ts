export const CHECKOUT_SESSION_REQUIRED_COPY = "Guarda tu progreso en tu cuenta antes de pagar.";

export const CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY =
  "El pago sandbox se activa cuando haya sesión. El monto siempre lo calcula el servidor.";

export const CHECKOUT_LOAD_FAILED_COPY = "No se pudo leer el checkout. Inténtalo de nuevo.";

export const CHECKOUT_PAY_FAILED_COPY = "No se pudo crear el pago. Inténtalo de nuevo.";

export const CHECKOUT_TURNSTILE_FAILED_COPY =
  "No se pudo verificar el desafío antiabuso. Complétalo de nuevo.";

export const CHECKOUT_RATE_LIMIT_COPY = "Demasiados intentos. Espera un minuto.";

function customerFacingServerError(serverError?: string | null): string | null {
  const trimmed = serverError?.trim() ?? "";
  if (!trimmed) return null;
  if (/\bBold\b/i.test(trimmed)) return null;
  return trimmed;
}

export function readCheckoutServerError(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const error = (payload as { error?: unknown }).error;
  if (typeof error !== "string") return null;
  const trimmed = error.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function checkoutLoadFailureMessage(status: number, serverError?: string | null): string | null {
  if (status === 401) return null;
  if (status === 500) return customerFacingServerError(serverError) || CHECKOUT_LOAD_FAILED_COPY;
  return null;
}

export function checkoutPayFailureMessage(status: number, serverError?: string | null): string {
  const visibleError = customerFacingServerError(serverError);
  if (status === 401) return CHECKOUT_SESSION_REQUIRED_COPY;
  if (status === 403) return visibleError || CHECKOUT_TURNSTILE_FAILED_COPY;
  if (status === 429) return visibleError || CHECKOUT_RATE_LIMIT_COPY;
  if (status === 500) return visibleError || CHECKOUT_PAY_FAILED_COPY;
  return CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY;
}
