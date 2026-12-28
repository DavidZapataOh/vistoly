import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/observability/sentry", () => ({
  captureRequestError: vi.fn(async () => undefined),
}));

describe("Next.js request error instrumentation", () => {
  it("forwards unhandled server errors to the Sentry reporter", async () => {
    const { captureRequestError } = await import("@/lib/observability/sentry");
    const { onRequestError } = await import("@/instrumentation");
    const error = new Error("unhandled route failure");
    await onRequestError(
      error,
      { path: "/api/checkout?email=ana@example.com", method: "POST", headers: {} },
      {
        routerKind: "App Router",
        routePath: "/app/api/checkout/route",
        routeType: "route",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
    expect(captureRequestError).toHaveBeenCalledWith({
      error,
      path: "/api/checkout?email=ana@example.com",
      method: "POST",
      routePath: "/app/api/checkout/route",
      routeType: "route",
    });
  });
});
