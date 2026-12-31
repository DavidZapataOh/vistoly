export const MAGIC_LINK_SENT_COPY =
  "Te enviamos un enlace al correo. Ábrelo en este mismo teléfono para no perder el progreso.";

export const MAGIC_LINK_FAILED_COPY =
  "No pudimos enviar el enlace. Revisa el correo e inténtalo de nuevo.";

export const MAGIC_LINK_RATE_LIMIT_COPY =
  "Pediste demasiados enlaces. Espera un momento e inténtalo de nuevo.";

export type EmailAuthError = {
  code?: string | null;
  message?: string | null;
  status?: number | null;
} | null;

export type EmailAuthClient = {
  auth: {
    updateUser: (
      attributes: { email: string },
      options: { emailRedirectTo: string },
    ) => Promise<{ error: EmailAuthError }>;
    signInWithOtp: (credentials: {
      email: string;
      options: { emailRedirectTo: string; shouldCreateUser: boolean };
    }) => Promise<{ error: EmailAuthError }>;
  };
};

function errorBlob(error: EmailAuthError): string {
  if (!error) return "";
  return [error.code, error.message].filter(Boolean).join(" ").toLowerCase();
}

export function shouldFallbackFromEmailUpdate(error: EmailAuthError): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toLowerCase();
  if (code === "email_exists" || code === "user_already_exists") {
    return true;
  }
  const blob = errorBlob(error);
  return (
    blob.includes("email_exists") ||
    blob.includes("user_already_exists") ||
    blob.includes("already been registered") ||
    blob.includes("already registered") ||
    blob.includes("email address already exists")
  );
}

export function isEmailSendRateLimit(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  const code = typeof candidate.code === "string" ? candidate.code.toLowerCase() : "";
  if (code === "over_email_send_rate_limit") return true;
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  return message.includes("over_email_send_rate_limit");
}

export function magicLinkErrorCopy(error: unknown): string {
  if (isEmailSendRateLimit(error)) return MAGIC_LINK_RATE_LIMIT_COPY;
  return MAGIC_LINK_FAILED_COPY;
}

export async function sendAccountMagicLink(
  client: EmailAuthClient,
  input: { email: string; redirectTo: string; isAnonymous: boolean },
): Promise<{ error: EmailAuthError }> {
  const email = input.email.trim();

  if (input.isAnonymous) {
    const updated = await client.auth.updateUser(
      { email },
      { emailRedirectTo: input.redirectTo },
    );
    if (!updated.error) return { error: null };
    if (!shouldFallbackFromEmailUpdate(updated.error)) {
      return { error: updated.error };
    }

    return client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: input.redirectTo, shouldCreateUser: false },
    });
  }

  return client.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: input.redirectTo, shouldCreateUser: true },
  });
}
