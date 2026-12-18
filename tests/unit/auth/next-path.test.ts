import { describe, expect, it } from "vitest";
import { sanitizeNextPath } from "@/lib/auth/next-path";

describe("sanitizeNextPath", () => {
  it("rejects protocol-relative, backslash, and off-origin targets", () => {
    expect(sanitizeNextPath("//evil.com")).toBe("/escaner");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/escaner");
    expect(sanitizeNextPath("https://evil.com")).toBe("/escaner");
    expect(sanitizeNextPath("https://evil.com/phish", "https://vistoly.com")).toBe("/escaner");
  });

  it("keeps a same-origin relative path", () => {
    expect(sanitizeNextPath("/resultado")).toBe("/resultado");
    expect(sanitizeNextPath("/resultado?ok=1", "https://vistoly.com")).toBe("/resultado?ok=1");
  });
});
