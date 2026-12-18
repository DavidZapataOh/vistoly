import { describe, expect, it } from "vitest";
import {
  computeConsentHash,
  hashIp,
  personalConsentDoesNotGrantSensitive,
} from "@/lib/vault/consent";
import { classifyAuthCallbackError } from "@/lib/auth/callback-error";

describe("consent hash chain", () => {
  it("hashes the same payload to the same digest", () => {
    const input = {
      prevHash: null,
      subjectId: "11111111-1111-1111-1111-111111111111",
      purpose: "datos_personales" as const,
      channel: "web" as const,
      textVersion: "2026-12-18.personal.v1",
      granted: true,
      ipHash: hashIp("203.0.113.10"),
      createdAt: "2026-12-18 18:00:00+00",
    };
    expect(computeConsentHash(input)).toBe(computeConsentHash(input));
    expect(computeConsentHash(input)).toHaveLength(64);
  });

  it("changes the digest when prev_hash changes", () => {
    const base = {
      prevHash: null as string | null,
      subjectId: "11111111-1111-1111-1111-111111111111",
      purpose: "datos_personales" as const,
      channel: "web" as const,
      textVersion: "2026-12-18.personal.v1",
      granted: true,
      ipHash: null,
      createdAt: "2026-12-18 18:00:00+00",
    };
    const first = computeConsentHash(base);
    const second = computeConsentHash({ ...base, prevHash: first, granted: false });
    expect(second).not.toBe(first);
  });

  it("never treats personal-data consent as sensitive-data consent", () => {
    expect(personalConsentDoesNotGrantSensitive("datos_personales", true)).toBe(true);
    expect(personalConsentDoesNotGrantSensitive("datos_sensibles", true)).toBe(false);
  });

  it("hashes IPs and never returns the raw address", () => {
    const hashed = hashIp("198.51.100.20");
    expect(hashed).toHaveLength(64);
    expect(hashed).not.toContain("198.51.100.20");
  });
});

describe("auth callback errors", () => {
  it("classifies an expired magic link", () => {
    expect(
      classifyAuthCallbackError({
        error: "access_denied",
        errorCode: "otp_expired",
        errorDescription: "Email link is invalid or has expired",
      }),
    ).toBe("expired");
  });
});
