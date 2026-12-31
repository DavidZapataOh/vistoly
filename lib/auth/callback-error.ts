import { isGoogleLinkFallbackCallback } from "@/lib/auth/google-sign-in";
import { sanitizeNextPath } from "@/lib/auth/next-path";

export type AuthCallbackErrorCode = "expired" | "invalid" | "missing";

export function classifyAuthCallbackError(input: {
  error?: string | null;
  errorCode?: string | null;
  errorDescription?: string | null;
}): AuthCallbackErrorCode | null {
  const blob = [input.error, input.errorCode, input.errorDescription]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (!blob) return null;
  if (blob.includes("otp_expired") || blob.includes("expired") || blob.includes("flow_state_expired")) {
    return "expired";
  }
  if (blob.includes("missing") || blob.includes("code")) {
    return "invalid";
  }
  return "invalid";
}

export function cuentaErrorPath(code: AuthCallbackErrorCode, nextPath?: string | null): string {
  const params = new URLSearchParams({ error: code });
  if (nextPath) {
    params.set("next", sanitizeNextPath(nextPath));
  }
  return `/cuenta?${params.toString()}`;
}

export function authContinuePath(nextPath: string, retryGoogle = false): string {
  const params = new URLSearchParams({ next: sanitizeNextPath(nextPath) });
  if (retryGoogle) params.set("retry", "google");
  return `/auth/continuar?${params.toString()}`;
}

export { isGoogleLinkFallbackCallback };
