import { afterEach, describe, expect, it } from "vitest";
import {
  boldConfigured,
  boldEnv,
  boldWebhookSecret,
  isLocalSimulationEnabled,
  parseBoldWebhookEvent,
  verifyBoldSignature,
  signBoldWebhook,
} from "@/lib/payments/bold";

const original = { ...process.env };

afterEach(() => {
  process.env.BOLD_ENV = original.BOLD_ENV;
  process.env.BOLD_IDENTITY_KEY = original.BOLD_IDENTITY_KEY;
  process.env.BOLD_WEBHOOK_SECRET = original.BOLD_WEBHOOK_SECRET;
  process.env.VERCEL = original.VERCEL;
  process.env.BOLD_ALLOW_LOCAL_SIMULATION = original.BOLD_ALLOW_LOCAL_SIMULATION;
});

describe("Bold webhook parsing and runtime gates", () => {
  it("rejects incomplete webhook payloads and accepts a signed sale", () => {
    expect(parseBoldWebhookEvent(null)).toBeNull();
    expect(parseBoldWebhookEvent({ type: "OTHER" })).toBeNull();
    expect(parseBoldWebhookEvent({ type: "SALE_APPROVED", id: "evt" })).toBeNull();
    expect(
      parseBoldWebhookEvent({
        type: "SALE_APPROVED",
        id: "evt",
        data: { payment_id: "pay", amount: { total: "nope" } },
      }),
    ).toBeNull();

    const event = parseBoldWebhookEvent({
      type: "SALE_APPROVED",
      id: "evt-1",
      subject: "pay-1",
      data: {
        amount: { total: 199000, currency: "cop" },
        payment_method: "PSE",
        metadata: { reference: "ref-1" },
      },
    });
    expect(event).toMatchObject({
      paymentId: "pay-1",
      amountTotal: 199000,
      currency: "COP",
      reference: "ref-1",
    });

    const raw = JSON.stringify({ ok: true });
    const signature = signBoldWebhook(raw, "secret");
    expect(verifyBoldSignature(raw, signature, "secret")).toBe(true);
    expect(verifyBoldSignature(raw, "short", "secret")).toBe(false);
    expect(verifyBoldSignature(raw, null, "secret")).toBe(false);
  });

  it("keeps production webhooks closed without a secret and disables simulation on Vercel", () => {
    process.env.BOLD_ENV = "production";
    process.env.BOLD_IDENTITY_KEY = "identity";
    delete process.env.BOLD_WEBHOOK_SECRET;
    expect(boldEnv()).toBe("production");
    expect(boldWebhookSecret()).toBeUndefined();
    expect(boldConfigured()).toBe(false);

    process.env.BOLD_WEBHOOK_SECRET = "prod-secret";
    expect(boldConfigured()).toBe(true);

    process.env.VERCEL = "1";
    process.env.BOLD_ENV = "sandbox";
    delete process.env.BOLD_IDENTITY_KEY;
    expect(isLocalSimulationEnabled()).toBe(false);
  });
});
