import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BOLD_PAYMENT_METHODS,
  appBaseUrl,
  boldWebhookSecret,
  buildPaymentLinkPayload,
  centsToCop,
  copToCents,
  isLocalSimulationEnabled,
  parsePaymentLinkResponse,
  saasPaymentDescription,
  signBoldWebhook,
  verifyBoldSignature,
} from "@/lib/payments/bold";
import {
  CHECKOUT_RETURN_POLL_INTERVAL_MS,
  CHECKOUT_RETURN_POLL_WINDOW_MS,
  checkoutReturnPollAttempts,
  shouldPollCheckoutReturn,
} from "@/lib/payments/checkout-return";

const SECRET = "test_bold_webhook_secret";

describe("Bold payment link payload", () => {
  it("sends whole COP pesos, CLOSE amount type, SaaS description, and no VAT array", () => {
    const payload = buildPaymentLinkPayload({
      amountCop: 199000,
      reference: "vis_abc_123",
      people: 1,
      orderId: "11111111-1111-1111-1111-111111111111",
    });

    expect(payload.amount_type).toBe("CLOSE");
    expect(payload.amount.currency).toBe("COP");
    expect(payload.amount.total_amount).toBe(199000);
    expect(payload.amount.total_amount).not.toBe(19900000);
    expect(payload.amount.tip_amount).toBe(0);
    expect(payload.amount).not.toHaveProperty("taxes");
    expect(payload.payment_methods).toEqual([...BOLD_PAYMENT_METHODS]);
    expect(payload.description).toBe("Acceso plataforma SaaS en la nube Vistoly - 1 viajero(s)");
    expect(payload.description).not.toMatch(/licencia de software|asesor[ií]a|tramitaci[oó]n/i);
    expect(JSON.stringify(payload)).not.toContain("taxes");
  });

  it("keeps extra travelers on whole COP totals without a 100x conversion", () => {
    const payload = buildPaymentLinkPayload({
      amountCop: 199000 + 149000,
      reference: "vis_group_2",
      people: 2,
      orderId: "22222222-2222-2222-2222-222222222222",
    });
    expect(payload.amount.total_amount).toBe(348000);
    expect(saasPaymentDescription(2)).toBe("Acceso plataforma SaaS en la nube Vistoly - 2 viajero(s)");
  });

  it("converts stored cents back to whole COP without dropping pesos", () => {
    expect(copToCents(199000)).toBe(19900000);
    expect(centsToCop(19900000)).toBe(199000);
  });

  it("parses the Bold payment link payload", () => {
    expect(
      parsePaymentLinkResponse({
        payload: { payment_link: "LNK_H7S4XXXX", url: "https://checkout.bold.co/LNK_H7S4XXXX" },
        errors: [],
      }),
    ).toEqual({
      paymentLink: "LNK_H7S4XXXX",
      url: "https://checkout.bold.co/LNK_H7S4XXXX",
    });
  });
});

describe("Bold webhook signature", () => {
  const rawBody = JSON.stringify({
    id: "e4f8c1b9-3d02-4a7c-8e51-f672a9b3d0e4",
    type: "SALE_APPROVED",
    data: { payment_id: "PAY1", amount: { currency: "COP", total: 199000 } },
  });

  it("accepts a valid Base64 plus HMAC-SHA256 signature", () => {
    const signature = signBoldWebhook(rawBody, SECRET);
    const encoded = Buffer.from(rawBody, "utf8").toString("base64");
    const expected = createHmac("sha256", SECRET).update(encoded).digest("hex");
    expect(signature).toBe(expected);
    expect(verifyBoldSignature(rawBody, signature, SECRET)).toBe(true);
  });

  it("rejects an invalid signature, a missing header, and a different body", () => {
    const signature = signBoldWebhook(rawBody, SECRET);
    expect(verifyBoldSignature(rawBody, "00".repeat(32), SECRET)).toBe(false);
    expect(verifyBoldSignature(rawBody, null, SECRET)).toBe(false);
    expect(verifyBoldSignature(`${rawBody} `, signature, SECRET)).toBe(false);
  });

  it("uses a timing-safe comparison that fails closed on length mismatch", () => {
    expect(verifyBoldSignature(rawBody, "abcd", SECRET)).toBe(false);
  });

  it("verifies Bold sandbox signatures signed with an empty secret", () => {
    const signature = signBoldWebhook(rawBody, "");
    const encoded = Buffer.from(rawBody, "utf8").toString("base64");
    const expected = createHmac("sha256", "").update(encoded).digest("hex");
    expect(signature).toBe(expected);
    expect(verifyBoldSignature(rawBody, signature, "")).toBe(true);
  });
});

describe("Bold runtime configuration", () => {
  const original = {
    BOLD_ENV: process.env.BOLD_ENV,
    BOLD_IDENTITY_KEY: process.env.BOLD_IDENTITY_KEY,
    BOLD_WEBHOOK_SECRET: process.env.BOLD_WEBHOOK_SECRET,
    BOLD_ALLOW_LOCAL_SIMULATION: process.env.BOLD_ALLOW_LOCAL_SIMULATION,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("disables local simulation on Vercel production and preview even in Bold sandbox", () => {
    process.env.BOLD_ENV = "sandbox";
    delete process.env.BOLD_IDENTITY_KEY;
    vi.stubEnv("NODE_ENV", "test");
    process.env.BOLD_ALLOW_LOCAL_SIMULATION = "true";

    process.env.VERCEL_ENV = "production";
    delete process.env.VERCEL;
    expect(isLocalSimulationEnabled()).toBe(false);

    process.env.VERCEL_ENV = "preview";
    expect(isLocalSimulationEnabled()).toBe(false);

    delete process.env.VERCEL_ENV;
    process.env.VERCEL = "1";
    expect(isLocalSimulationEnabled()).toBe(false);
  });

  it("allows local simulation only off Vercel in test or with the explicit flag", () => {
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.BOLD_IDENTITY_KEY;
    vi.stubEnv("NODE_ENV", "test");
    expect(isLocalSimulationEnabled()).toBe(true);

    vi.stubEnv("NODE_ENV", "development");
    delete process.env.BOLD_ALLOW_LOCAL_SIMULATION;
    expect(isLocalSimulationEnabled()).toBe(false);

    process.env.BOLD_ALLOW_LOCAL_SIMULATION = "true";
    expect(isLocalSimulationEnabled()).toBe(true);
  });

  it("defaults Bold sandbox webhook secret to empty when the identity key is set", () => {
    process.env.BOLD_ENV = "sandbox";
    process.env.BOLD_IDENTITY_KEY = "sandbox_identity_key";
    delete process.env.BOLD_WEBHOOK_SECRET;
    expect(boldWebhookSecret()).toBe("");

    process.env.BOLD_WEBHOOK_SECRET = "";
    expect(boldWebhookSecret()).toBe("");
  });

  it("accepts a local-simulation webhook secret without a Bold identity key", () => {
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.BOLD_IDENTITY_KEY;
    process.env.BOLD_ENV = "sandbox";
    process.env.BOLD_ALLOW_LOCAL_SIMULATION = "true";
    vi.stubEnv("NODE_ENV", "development");
    process.env.BOLD_WEBHOOK_SECRET = "loadtest-bold-secret";
    expect(boldWebhookSecret()).toBe("loadtest-bold-secret");
  });

  it("rejects a missing or empty production webhook secret", () => {
    process.env.BOLD_ENV = "production";
    process.env.BOLD_IDENTITY_KEY = "prod_identity_key";
    delete process.env.BOLD_WEBHOOK_SECRET;
    expect(boldWebhookSecret()).toBeUndefined();

    process.env.BOLD_WEBHOOK_SECRET = "";
    expect(boldWebhookSecret()).toBeUndefined();
  });

  it("builds an https callback base URL from Vercel hosts when NEXT_PUBLIC_APP_URL is unset", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "vistoly.vercel.app";
    process.env.VERCEL_URL = "vistoly-git-preview.vercel.app";
    expect(appBaseUrl()).toBe("https://vistoly.vercel.app");

    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    expect(appBaseUrl()).toBe("https://vistoly-git-preview.vercel.app");
  });
});

describe("checkout return polling", () => {
  it("polls every 3 seconds for about 30 seconds after returning from Bold", () => {
    expect(CHECKOUT_RETURN_POLL_INTERVAL_MS).toBe(3000);
    expect(CHECKOUT_RETURN_POLL_WINDOW_MS).toBe(30000);
    expect(checkoutReturnPollAttempts()).toBe(10);
    expect(shouldPollCheckoutReturn({ order: "order-1", ref: null, paid: false })).toBe(true);
    expect(shouldPollCheckoutReturn({ order: null, ref: "vis_abc", paid: false })).toBe(true);
    expect(shouldPollCheckoutReturn({ order: "order-1", ref: "vis_abc", paid: true })).toBe(false);
    expect(shouldPollCheckoutReturn({ order: null, ref: null, paid: false })).toBe(false);
  });
});
