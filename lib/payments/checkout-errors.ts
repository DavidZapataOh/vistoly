export const CHECKOUT_SESSION_REQUIRED_COPY = "Guarda tu progreso en tu cuenta antes de pagar.";

export const CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY =
  "El pago sandbox se activa cuando haya sesión. El monto siempre lo calcula el servidor.";

export const CHECKOUT_LOAD_FAILED_COPY = "No se pudo leer el checkout. Inténtalo de nuevo.";

export const CHECKOUT_PAY_FAILED_COPY = "No se pudo crear el pago. Inténtalo de nuevo.";

export function readCheckoutServerError(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const error = (payload as { error?: unknown }).error;
  if (typeof error !== "string") return null;
  const trimmed = error.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function checkoutLoadFailureMessage(status: number, serverError?: string | null): string | null {
  if (status === 401) return null;
  if (status === 500) return serverError?.trim() || CHECKOUT_LOAD_FAILED_COPY;
  return null;
}

export function checkoutPayFailureMessage(status: number, serverError?: string | null): string {
  if (status === 401) return CHECKOUT_SESSION_REQUIRED_COPY;
  if (status === 500) return serverError?.trim() || CHECKOUT_PAY_FAILED_COPY;
  return CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY;
}
