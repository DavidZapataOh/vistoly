import { afterEach, describe, expect, it, vi } from "vitest";
import { captureServerException, isSentryConfigured } from "@/lib/observability/sentry";

describe("Sentry reporter", () => {
  const original = process.env.SENTRY_DSN;

  afterEach(() => {
    if (original === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = original;
    vi.unstubAllGlobals();
  });

  it("stays inactive without a DSN and still scrubs the log payload", async () => {
    delete process.env.SENTRY_DSN;
    expect(isSentryConfigured()).toBe(false);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await captureServerException(new Error("Login failed for ana@example.com"));
    expect(spy.mock.calls[0]?.[0]).not.toContain("ana@example.com");
    spy.mockRestore();
  });
});
