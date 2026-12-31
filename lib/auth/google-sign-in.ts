export const GOOGLE_OPEN_FAILED_COPY =
  "No pudimos abrir Google. Puedes guardar el progreso con tu correo.";

export const AUTH_RESTORE_KEY = "vistoly.auth.restore";

export type GoogleAuthError = {
  code?: string | null;
  message?: string | null;
} | null;

export type GoogleAuthClient = {
  auth: {
    linkIdentity: (credentials: {
      provider: "google";
      options: { redirectTo: string };
    }) => Promise<{ error: GoogleAuthError }>;
    signInWithOAuth: (credentials: {
      provider: "google";
      options: { redirectTo: string };
    }) => Promise<{ error: GoogleAuthError }>;
  };
};

export function shouldFallbackFromGoogleLink(error: GoogleAuthError): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toLowerCase();
  if (code === "identity_already_exists" || code === "manual_linking_disabled") {
    return true;
  }
  const message = (error.message ?? "").toLowerCase();
  return (
    message.includes("identity_already_exists") ||
    message.includes("identity is already linked") ||
    message.includes("manual_linking_disabled") ||
    message.includes("manual linking is disabled")
  );
}

export function isGoogleLinkFallbackCallback(input: {
  error?: string | null;
  errorCode?: string | null;
  errorDescription?: string | null;
}): boolean {
  return shouldFallbackFromGoogleLink({
    code: input.errorCode ?? input.error,
    message: [input.error, input.errorCode, input.errorDescription].filter(Boolean).join(" "),
  });
}

export function markDiagnosisRestorePending(
  storage: Pick<Storage, "setItem"> | null | undefined,
): void {
  storage?.setItem(AUTH_RESTORE_KEY, "1");
}

export function hasDiagnosisRestorePending(
  storage: Pick<Storage, "getItem"> | null | undefined,
): boolean {
  return storage?.getItem(AUTH_RESTORE_KEY) === "1";
}

export function clearDiagnosisRestorePending(
  storage: Pick<Storage, "removeItem"> | null | undefined,
): void {
  storage?.removeItem(AUTH_RESTORE_KEY);
}

export async function startGoogleSignIn(
  client: GoogleAuthClient,
  input: { redirectTo: string; isAnonymous: boolean },
): Promise<{ error: GoogleAuthError }> {
  if (input.isAnonymous) {
    const linked = await client.auth.linkIdentity({
      provider: "google",
      options: { redirectTo: input.redirectTo },
    });
    if (!linked.error) return { error: null };
    if (!shouldFallbackFromGoogleLink(linked.error)) {
      return { error: linked.error };
    }
  }

  return client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: input.redirectTo },
  });
}
