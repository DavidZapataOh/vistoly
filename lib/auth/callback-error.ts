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

export function cuentaErrorPath(code: AuthCallbackErrorCode): string {
  return `/cuenta?error=${code}`;
}
