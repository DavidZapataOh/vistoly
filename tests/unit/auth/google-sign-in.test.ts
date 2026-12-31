import { describe, expect, it, vi } from "vitest";
import {
  GOOGLE_OPEN_FAILED_COPY,
  shouldFallbackFromGoogleLink,
  startGoogleSignIn,
  type GoogleAuthClient,
} from "@/lib/auth/google-sign-in";

function client(overrides?: {
  linkError?: { code?: string; message?: string } | null;
  oauthError?: { code?: string; message?: string } | null;
}): GoogleAuthClient & {
  linkIdentity: ReturnType<typeof vi.fn>;
  signInWithOAuth: ReturnType<typeof vi.fn>;
} {
  const linkIdentity = vi.fn(async () => ({ error: overrides?.linkError ?? null }));
  const signInWithOAuth = vi.fn(async () => ({ error: overrides?.oauthError ?? null }));
  return {
    linkIdentity,
    signInWithOAuth,
    auth: { linkIdentity, signInWithOAuth },
  };
}

describe("Google sign-in fallback", () => {
  it("keeps the Spanish recovery copy when Google cannot open", () => {
    expect(GOOGLE_OPEN_FAILED_COPY).toBe(
      "No pudimos abrir Google. Puedes guardar el progreso con tu correo.",
    );
  });

  it("falls back when the Google identity already belongs to another user", () => {
    expect(shouldFallbackFromGoogleLink({ code: "identity_already_exists" })).toBe(true);
    expect(shouldFallbackFromGoogleLink({ message: "Identity is already linked" })).toBe(true);
  });

  it("falls back when manual linking is unavailable", () => {
    expect(shouldFallbackFromGoogleLink({ code: "manual_linking_disabled" })).toBe(true);
  });

  it("does not fall back for unrelated Google errors", () => {
    expect(shouldFallbackFromGoogleLink({ code: "provider_disabled" })).toBe(false);
    expect(shouldFallbackFromGoogleLink(null)).toBe(false);
  });

  it("links an anonymous session when linking succeeds", async () => {
    const auth = client();
    await expect(
      startGoogleSignIn(auth, { redirectTo: "https://vistoly.com/auth/callback?next=/expediente", isAnonymous: true }),
    ).resolves.toEqual({ error: null });
    expect(auth.linkIdentity).toHaveBeenCalledOnce();
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("signs in with OAuth when linking fails because the identity already exists", async () => {
    const auth = client({ linkError: { code: "identity_already_exists" } });
    await expect(
      startGoogleSignIn(auth, { redirectTo: "https://vistoly.com/auth/callback?next=/expediente", isAnonymous: true }),
    ).resolves.toEqual({ error: null });
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "https://vistoly.com/auth/callback?next=/expediente" },
    });
  });

  it("signs in with OAuth when manual linking is disabled", async () => {
    const auth = client({ linkError: { code: "manual_linking_disabled" } });
    await startGoogleSignIn(auth, {
      redirectTo: "https://vistoly.com/auth/callback?next=/expediente",
      isAnonymous: true,
    });
    expect(auth.signInWithOAuth).toHaveBeenCalledOnce();
  });

  it("uses OAuth directly when the session is not anonymous", async () => {
    const auth = client();
    await startGoogleSignIn(auth, {
      redirectTo: "https://vistoly.com/auth/callback?next=/expediente",
      isAnonymous: false,
    });
    expect(auth.linkIdentity).not.toHaveBeenCalled();
    expect(auth.signInWithOAuth).toHaveBeenCalledOnce();
  });
});
