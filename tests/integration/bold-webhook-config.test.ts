import { afterEach, describe, expect, it, vi } from "vitest";
import { signBoldWebhook } from "@/lib/payments/bold";

vi.mock("server-only", () => ({}));

const paid = { value: false };

vi.mock("@/lib/payments/store", () => ({
  createSupabasePaymentStore: () => ({
    insertEvent: async () => "inserted",
    getOrderByReference: async () => null,
    getOrderByPaymentLink: async () => null,
    markPaid: async () => {
      paid.value = true;
      return "paid";
    },
    markFailed: async () => undefined,
    markRefunded: async () => undefined,
    markReview: async () => undefined,
    hasPaymentSucceeded: async () => false,
    recordPaymentSucceeded: async () => undefined,
    logEvent: async () => undefined,
  }),
}));

describe("Bold webhook route configuration", () => {
  const original = {
    BOLD_ENV: process.env.BOLD_ENV,
    BOLD_IDENTITY_KEY: process.env.BOLD_IDENTITY_KEY,
    BOLD_WEBHOOK_SECRET: process.env.BOLD_WEBHOOK_SECRET,
  };

  afterEach(() => {
    paid.value = false;
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("returns 503 in production when the webhook secret is missing or empty", async () => {
    process.env.BOLD_ENV = "production";
    process.env.BOLD_IDENTITY_KEY = "prod_identity_key";
    const { POST } = await import("@/app/api/webhooks/bold/route");
    const rawBody = JSON.stringify({
      id: "evt-prod-secret",
      type: "SALE_APPROVED",
      data: { payment_id: "pay-prod", amount: { currency: "COP", total: 199000 } },
    });

    delete process.env.BOLD_WEBHOOK_SECRET;
    const missing = await POST(
      new Request("http://localhost/api/webhooks/bold", {
        method: "POST",
        headers: { "x-bold-signature": signBoldWebhook(rawBody, "unused") },
        body: rawBody,
      }),
    );
    expect(missing.status).toBe(503);
    expect(paid.value).toBe(false);

    process.env.BOLD_WEBHOOK_SECRET = "";
    const empty = await POST(
      new Request("http://localhost/api/webhooks/bold", {
        method: "POST",
        headers: { "x-bold-signature": signBoldWebhook(rawBody, "") },
        body: rawBody,
      }),
    );
    expect(empty.status).toBe(503);
    expect(paid.value).toBe(false);
  });
});
