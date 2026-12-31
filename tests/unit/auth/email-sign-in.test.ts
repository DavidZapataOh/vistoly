import { describe, expect, it, vi } from "vitest";
import {
  MAGIC_LINK_FAILED_COPY,
  MAGIC_LINK_RATE_LIMIT_COPY,
  MAGIC_LINK_SENT_COPY,
  magicLinkErrorCopy,
  sendAccountMagicLink,
  shouldFallbackFromEmailUpdate,
  type EmailAuthClient,
} from "@/lib/auth/email-sign-in";
import {
  shouldFallbackFromGoogleLink,
  startGoogleSignIn,
  type GoogleAuthClient,
} from "@/lib/auth/google-sign-in";

const redirectTo = "https://vistoly.com/auth/callback?next=/expediente";

function emailClient(overrides?: {
  updateError?: { code?: string; message?: string; status?: number } | null;
  otpError?: { code?: string; message?: string; status?: number } | null;
}): EmailAuthClient & {
  updateUser: ReturnType<typeof vi.fn>;
  signInWithOtp: ReturnType<typeof vi.fn>;
} {
  const updateUser = vi.fn(async () => ({ error: overrides?.updateError ?? null }));
  const signInWithOtp = vi.fn(async () => ({ error: overrides?.otpError ?? null }));
  return {
    updateUser,
    signInWithOtp,
    auth: { updateUser, signInWithOtp },
  };
}

function googleClient(overrides?: {
  linkError?: { code?: string; message?: string } | null;
}): GoogleAuthClient & {
  linkIdentity: ReturnType<typeof vi.fn>;
  signInWithOAuth: ReturnType<typeof vi.fn>;
} {
  const linkIdentity = vi.fn(async () => ({ error: overrides?.linkError ?? null }));
  const signInWithOAuth = vi.fn(async () => ({ error: null }));
  return {
    linkIdentity,
    signInWithOAuth,
    auth: { linkIdentity, signInWithOAuth },
  };
}

describe("email magic-link fallback", () => {
  it("keeps the same success copy for new and returning emails", () => {
    expect(MAGIC_LINK_SENT_COPY).toBe(
      "Te enviamos un enlace al correo. Ábrelo en este mismo teléfono para no perder el progreso.",
    );
    expect(MAGIC_LINK_SENT_COPY.toLowerCase()).not.toContain("existe");
    expect(MAGIC_LINK_FAILED_COPY.toLowerCase()).not.toContain("existe");
  });

  it("falls back when the anonymous email already belongs to an account", () => {
    expect(shouldFallbackFromEmailUpdate({ code: "email_exists", status: 422 })).toBe(true);
    expect(shouldFallbackFromEmailUpdate({ code: "user_already_exists" })).toBe(true);
    expect(
      shouldFallbackFromEmailUpdate({
        message: "A user with this email address has already been registered",
      }),
    ).toBe(true);
  });

  it("does not fall back for unrelated update errors", () => {
    expect(shouldFallbackFromEmailUpdate({ code: "over_email_send_rate_limit" })).toBe(false);
    expect(shouldFallbackFromEmailUpdate({ code: "email_address_invalid" })).toBe(false);
    expect(shouldFallbackFromEmailUpdate(null)).toBe(false);
  });

  it("maps email send rate limits to a clear Spanish message", () => {
    expect(magicLinkErrorCopy({ code: "over_email_send_rate_limit" })).toBe(MAGIC_LINK_RATE_LIMIT_COPY);
    expect(magicLinkErrorCopy({ message: "over_email_send_rate_limit" })).toBe(
      MAGIC_LINK_RATE_LIMIT_COPY,
    );
    expect(magicLinkErrorCopy({ code: "email_exists" })).toBe(MAGIC_LINK_FAILED_COPY);
    expect(MAGIC_LINK_RATE_LIMIT_COPY).toBe(
      "Pediste demasiados enlaces. Espera un momento e inténtalo de nuevo.",
    );
  });

  it("converts a brand-new anonymous user with updateUser", async () => {
    const auth = emailClient();
    await expect(
      sendAccountMagicLink(auth, {
        email: "nueva@correo.com",
        redirectTo,
        isAnonymous: true,
      }),
    ).resolves.toEqual({ error: null });
    expect(auth.updateUser).toHaveBeenCalledWith(
      { email: "nueva@correo.com" },
      { emailRedirectTo: redirectTo },
    );
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("signs a returning anonymous user into the existing account without creating another", async () => {
    const auth = emailClient({ updateError: { code: "email_exists", status: 422 } });
    await expect(
      sendAccountMagicLink(auth, {
        email: "laura@correo.com",
        redirectTo,
        isAnonymous: true,
      }),
    ).resolves.toEqual({ error: null });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "laura@correo.com",
      options: { emailRedirectTo: redirectTo, shouldCreateUser: false },
    });
  });

  it("sends a magic link when there is no anonymous session", async () => {
    const auth = emailClient();
    await sendAccountMagicLink(auth, {
      email: "laura@correo.com",
      redirectTo,
      isAnonymous: false,
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "laura@correo.com",
      options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
    });
  });

  it("sends a magic link for a user who is already signed in", async () => {
    const auth = emailClient();
    await sendAccountMagicLink(auth, {
      email: "laura@correo.com",
      redirectTo,
      isAnonymous: false,
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signInWithOtp).toHaveBeenCalledOnce();
  });

  it("returns the fallback error without treating it as a sent link", async () => {
    const auth = emailClient({
      updateError: { code: "email_exists", status: 422 },
      otpError: { code: "over_email_send_rate_limit", status: 429 },
    });
    await expect(
      sendAccountMagicLink(auth, {
        email: "laura@correo.com",
        redirectTo,
        isAnonymous: true,
      }),
    ).resolves.toEqual({ error: { code: "over_email_send_rate_limit", status: 429 } });
  });
});

describe("Google sign-in paths", () => {
  it("links a brand-new anonymous Google identity", async () => {
    const auth = googleClient();
    await startGoogleSignIn(auth, { redirectTo, isAnonymous: true });
    expect(auth.linkIdentity).toHaveBeenCalledOnce();
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("falls back to OAuth when a returning Google identity already exists", async () => {
    const auth = googleClient({ linkError: { code: "identity_already_exists" } });
    await startGoogleSignIn(auth, { redirectTo, isAnonymous: true });
    expect(shouldFallbackFromGoogleLink({ code: "identity_already_exists" })).toBe(true);
    expect(auth.signInWithOAuth).toHaveBeenCalledOnce();
  });

  it("uses OAuth when there is no anonymous session", async () => {
    const auth = googleClient();
    await startGoogleSignIn(auth, { redirectTo, isAnonymous: false });
    expect(auth.linkIdentity).not.toHaveBeenCalled();
    expect(auth.signInWithOAuth).toHaveBeenCalledOnce();
  });

  it("uses OAuth when the visitor is already signed in", async () => {
    const auth = googleClient();
    await startGoogleSignIn(auth, { redirectTo, isAnonymous: false });
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo },
    });
  });
});
