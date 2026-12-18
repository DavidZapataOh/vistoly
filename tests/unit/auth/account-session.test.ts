import { describe, expect, it } from "vitest";
import { isAnonymousSession, isPermanentAccount, sessionUserId } from "@/lib/auth/account-session";

describe("account session claims", () => {
  it("treats an anonymous Supabase session as not a permanent account", () => {
    const claims = { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", is_anonymous: true };
    expect(sessionUserId(claims)).toBe("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    expect(isAnonymousSession(claims)).toBe(true);
    expect(isPermanentAccount(claims)).toBe(false);
  });

  it("treats a signed-in account as permanent", () => {
    const claims = { sub: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", is_anonymous: false };
    expect(isPermanentAccount(claims)).toBe(true);
  });

  it("treats a missing session as not permanent", () => {
    expect(isPermanentAccount(null)).toBe(false);
    expect(isPermanentAccount({ is_anonymous: true })).toBe(false);
  });
});
