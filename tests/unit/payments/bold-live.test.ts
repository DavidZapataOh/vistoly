import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertBoldRuntimeConfig,
  boldConfigured,
  boldWebhookSecret,
  buildPaymentLinkPayload,
  createPaymentLink,
  getPaymentLinkStatus,
  parseLinkDetails,
  parsePaymentLinkResponse,
} from "@/lib/payments/bold";

const original = { ...process.env };

afterEach(() => {
  vi.unstubAllGlobals();
  process.env.BOLD_IDENTITY_KEY = original.BOLD_IDENTITY_KEY;
  process.env.BOLD_ENV = original.BOLD_ENV;
  delete process.env.VERCEL;
});

describe("Bold live payment-link calls", () => {
  it("creates a link from the Bold payload and rejects a failed response", async () => {
    process.env.BOLD_IDENTITY_KEY = "identity-key";
    process.env.BOLD_ENV = "sandbox";
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ payload: { payment_link: "LNK_LIVE", url: "https://checkout.bold.co/LNK_LIVE" } }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchImpl);
    const created = await createPaymentLink({
      amountCop: 199000,
      reference: "vis_live_1",
      people: 1,
      orderId: "11111111-1111-4111-8111-111111111111",
    });
    expect(created.paymentLink).toBe("LNK_LIVE");
    expect(fetchImpl).toHaveBeenCalled();
    expect(String(fetchImpl.mock.calls.at(0)?.at(0))).toContain("/online/link/v1");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ errors: ["no"] }), { status: 500 })),
    );
    await expect(
      createPaymentLink({
        amountCop: 199000,
        reference: "vis_live_2",
        people: 1,
        orderId: "11111111-1111-4111-8111-111111111111",
      }),
    ).rejects.toThrow(/could not be created/);
  });

  it("reads local simulation status without inventing a paid order when no local API is set", async () => {
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.BOLD_API_URL;
    const idle = await getPaymentLinkStatus("LNK_SANDBOX");
    expect(idle).toMatchObject({ status: "ACTIVE", total: 0 });

    process.env.BOLD_API_URL = "http://bold.local";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ id: "LNK_SANDBOX", status: "PAID", total: 199000 }), { status: 200 }),
      ),
    );
    const paid = await getPaymentLinkStatus("LNK_SANDBOX");
    expect(paid.status).toBe("PAID");
    delete process.env.BOLD_API_URL;
  });

  it("reads a paid link status from Bold", async () => {
    process.env.BOLD_IDENTITY_KEY = "identity-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            payload: {
              id: "LNK_LIVE",
              status: "PAID",
              total: 199000,
              reference: "vis_live_1",
              transaction_id: "txn_1",
              payment_method: "PSE",
            },
          }),
          { status: 200 },
        ),
      ),
    );
    const details = await getPaymentLinkStatus("LNK_LIVE");
    expect(details.status).toBe("PAID");
    expect(details.transactionId).toBe("txn_1");
  });

  it("rejects incomplete Bold payloads and requires a production webhook secret", async () => {
    expect(() => parsePaymentLinkResponse(null)).toThrow(/invalid/);
    expect(() => parsePaymentLinkResponse({ payload: {} })).toThrow(/incomplete/);
    expect(() => parseLinkDetails(null)).toThrow(/invalid/);
    expect(() => parseLinkDetails({ status: "PAID", total: "nope" })).toThrow(/invalid/);
    expect(() =>
      buildPaymentLinkPayload({ amountCop: 0, reference: "vis_1", people: 1, orderId: "order" }),
    ).toThrow(/positive/);

    process.env.BOLD_IDENTITY_KEY = "identity-key";
    process.env.BOLD_ENV = "production";
    delete process.env.BOLD_WEBHOOK_SECRET;
    process.env.VERCEL = "1";
    expect(boldConfigured()).toBe(false);
    expect(() => assertBoldRuntimeConfig()).toThrow(/production/);
    expect(boldWebhookSecret()).toBeUndefined();

    process.env.BOLD_ENV = "sandbox";
    delete process.env.VERCEL;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "nope" }), { status: 500 })));
    await expect(getPaymentLinkStatus("LNK_LIVE")).rejects.toThrow(/could not be read/);
  });
});
