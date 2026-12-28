import { describe, expect, it } from "vitest";
import {
  TURNSTILE_EXPIRED_COPY,
  TURNSTILE_LOAD_FAILED_COPY,
  TURNSTILE_PENDING_COPY,
  TURNSTILE_RETRY_COPY,
  TURNSTILE_SCRIPT_SRC,
  TURNSTILE_TIMEOUT_COPY,
  reloadTurnstileScript,
} from "@/lib/security/turnstile-client";

describe("Turnstile client copy", () => {
  it("loads the explicit Turnstile script and keeps visitor copy in Spanish", () => {
    expect(TURNSTILE_SCRIPT_SRC).toContain("render=explicit");
    for (const copy of [
      TURNSTILE_PENDING_COPY,
      TURNSTILE_EXPIRED_COPY,
      TURNSTILE_LOAD_FAILED_COPY,
      TURNSTILE_RETRY_COPY,
      TURNSTILE_TIMEOUT_COPY,
    ]) {
      expect(copy).toMatch(/[áéíóúñ]|verificaci[oó]n|Reintentar/i);
      expect(copy).not.toMatch(/Verify you are human|Please complete/i);
    }
  });

  it("exposes a script reload helper for widget retries", () => {
    expect(typeof reloadTurnstileScript).toBe("function");
  });
});
