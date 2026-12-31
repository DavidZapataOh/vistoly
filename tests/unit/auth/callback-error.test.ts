import { describe, expect, it } from "vitest";
import {
  authContinuePath,
  classifyAuthCallbackError,
  cuentaErrorPath,
  isGoogleLinkFallbackCallback,
} from "@/lib/auth/callback-error";

describe("auth callback errors", () => {
  it("detects Google identity-link failures that should fall back to OAuth", () => {
    expect(
      isGoogleLinkFallbackCallback({
        error: "server_error",
        errorCode: "identity_already_exists",
      }),
    ).toBe(true);
    expect(
      isGoogleLinkFallbackCallback({
        errorCode: "manual_linking_disabled",
      }),
    ).toBe(true);
    expect(isGoogleLinkFallbackCallback({ errorCode: "otp_expired" })).toBe(false);
  });

  it("keeps the original next path on account errors and the continue route", () => {
    expect(cuentaErrorPath("invalid", "/expediente")).toBe("/cuenta?error=invalid&next=%2Fexpediente");
    expect(authContinuePath("/expediente")).toBe("/auth/continuar?next=%2Fexpediente");
    expect(authContinuePath("/expediente", true)).toBe(
      "/auth/continuar?next=%2Fexpediente&retry=google",
    );
    expect(authContinuePath(null)).toBe("/auth/continuar");
  });

  it("still classifies expired magic links", () => {
    expect(classifyAuthCallbackError({ errorCode: "otp_expired" })).toBe("expired");
  });
});
