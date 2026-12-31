import { describe, expect, it } from "vitest";
import { maskEmail } from "@/lib/auth/account-session";

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("david@gmail.com")).toBe("d***@gmail.com");
  });
});
