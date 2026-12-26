import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BOLD_PAYMENT_METHODS,
  buildPaymentLinkPayload,
  centsToCop,
  copToCents,
  parsePaymentLinkResponse,
  saasPaymentDescription,
  signBoldWebhook,
  verifyBoldSignature,
} from "@/lib/payments/bold";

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
});
