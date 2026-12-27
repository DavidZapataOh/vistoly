import { describe, expect, it } from "vitest";
import { hashPhone, normalizePhoneE164 } from "@/lib/messaging/whatsapp";

describe("WhatsApp phone normalization", () => {
  it("normalizes Colombia numbers to E.164", () => {
    expect(normalizePhoneE164("+57 300 123 4567")).toBe("+573001234567");
    expect(normalizePhoneE164("3001234567")).toBe("+573001234567");
    expect(normalizePhoneE164("573001234567")).toBe("+573001234567");
    expect(normalizePhoneE164("300123")).toBeNull();
  });

  it("hashes the exact normalized number", () => {
    expect(hashPhone("+57 300 123 4567")).toBe(hashPhone("573001234567"));
    expect(hashPhone("+573001234567")).not.toBe(hashPhone("+573001234500"));
  });
});
