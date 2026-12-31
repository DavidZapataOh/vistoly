import { describe, expect, it } from "vitest";
import { readOptionalNextPath } from "@/lib/auth/next-path";
import { resolvePostSignInPath } from "@/lib/auth/post-sign-in";

describe("post sign-in routing", () => {
  it("uses a safe next path when the visitor asked for one", () => {
    expect(
      resolvePostSignInPath({
        next: "/expediente",
        hasDossier: false,
        hasDiagnosis: true,
      }),
    ).toBe("/expediente");
  });

  it("sends a returning account with a dossier to the expediente", () => {
    expect(resolvePostSignInPath({ hasDossier: true, hasDiagnosis: true })).toBe("/expediente");
  });

  it("sends a saved diagnosis without a dossier to the result", () => {
    expect(resolvePostSignInPath({ hasDossier: false, hasDiagnosis: true })).toBe("/resultado");
  });

  it("sends a signed-in account with nothing saved to the scanner", () => {
    expect(resolvePostSignInPath({ hasDossier: false, hasDiagnosis: false })).toBe("/escaner");
  });

  it("ignores an unsafe next path and falls back to server state", () => {
    expect(readOptionalNextPath("//evil.com")).toBeNull();
    expect(
      resolvePostSignInPath({
        next: "https://evil.com",
        hasDossier: true,
        hasDiagnosis: true,
      }),
    ).toBe("/expediente");
  });
});
