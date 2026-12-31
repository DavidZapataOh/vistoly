import { describe, expect, it } from "vitest";
import {
  buildPaymentLinkPayload,
  centsToCop,
  copToCents,
  parseLinkDetails,
  parsePaymentLinkResponse,
  saasPaymentDescription,
} from "@/lib/payments/bold";

describe("Bold amount and link parsing", () => {
  it("converts whole pesos to cents and rejects fractional cents", () => {
    expect(copToCents(199_000)).toBe(19_900_000);
    expect(centsToCop(19_900_000)).toBe(199_000);
    expect(() => copToCents(199_000.5)).toThrow(/non-negative integer/);
    expect(() => centsToCop(150)).toThrow(/whole COP/);
  });

  it("builds a closed COP link and rejects a bad reference", () => {
    const payload = buildPaymentLinkPayload({
      amountCop: 199_000,
      reference: "ord_abc-1",
      people: 1,
      orderId: "11111111-1111-4111-8111-111111111111",
    });
    expect(payload.amount.total_amount).toBe(199_000);
    expect(payload.amount.currency).toBe("COP");
    expect(saasPaymentDescription(2)).toContain("2 viajero");
    expect(() =>
      buildPaymentLinkPayload({
        amountCop: 199_000,
        reference: "bad reference",
        people: 1,
        orderId: "11111111-1111-4111-8111-111111111111",
      }),
    ).toThrow(/reference/);
  });

  it("reads a payment link and rejects an unknown status", () => {
    expect(
      parsePaymentLinkResponse({
        payload: { payment_link: "LNK_1", url: "https://checkout.bold.co/LNK_1" },
      }),
    ).toEqual({ paymentLink: "LNK_1", url: "https://checkout.bold.co/LNK_1" });
    expect(() => parsePaymentLinkResponse({})).toThrow(/payload/);

    const details = parseLinkDetails({
      payload: {
        id: "LNK_1",
        status: "PAID",
        total: 199_000,
        reference: "ord_abc-1",
        transaction_id: "txn_1",
        payment_method: "PSE",
      },
    });
    expect(details.status).toBe("PAID");
    expect(details.transactionId).toBe("txn_1");
    expect(() => parseLinkDetails({ status: "WEIRD", total: 1 })).toThrow(/unknown/);
  });
});
