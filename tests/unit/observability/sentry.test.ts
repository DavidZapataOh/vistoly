import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSentryEvent, captureServerException, isSentryConfigured } from "@/lib/observability/sentry";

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

  it("posts a scrubbed envelope with a stack trace when a DSN is configured", async () => {
    process.env.SENTRY_DSN = "https://publickey@o123.ingest.sentry.io/456";
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await captureServerException(
      new Error("Checkout failed for ana@example.com"),
      { route: "checkout", email: "ana@example.com" },
      fetchImpl as unknown as typeof fetch,
    );

    expect(fetchImpl).toHaveBeenCalledOnce();
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(call[0])).toBe("https://o123.ingest.sentry.io/api/456/envelope/");
    const body = String(call[1].body);
    expect(body).toContain('"type":"event"');
    expect(body).not.toContain("ana@example.com");
    expect(body).toContain("[redacted]");
    expect(body).toContain("stacktrace");
    spy.mockRestore();
  });

  it("includes application frames in the Sentry event", () => {
    const error = new Error("boom");
    error.stack = "Error: boom\n    at pay (/var/task/app/api/checkout/route.ts:10:5)";
    const event = buildSentryEvent(error, { route: "checkout" });
    const serialized = JSON.stringify(event);
    expect(serialized).toContain("app/api/checkout/route.ts");
    expect(serialized).toContain('"route":"checkout"');
  });

  it("includes a stable fingerprint when one is provided", () => {
    const event = buildSentryEvent(new Error("KMS rewrap traveler failed"), {
      route: "jobs",
      fingerprint: "kms-rewrap-traveler",
    });
    expect(event.fingerprint).toEqual(["kms-rewrap-traveler"]);
  });
});
