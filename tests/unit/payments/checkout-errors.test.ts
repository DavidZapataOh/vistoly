import { describe, expect, it } from "vitest";
import {
  CHECKOUT_LOAD_FAILED_COPY,
  CHECKOUT_PAY_FAILED_COPY,
  CHECKOUT_RATE_LIMIT_COPY,
  CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY,
  CHECKOUT_SESSION_REQUIRED_COPY,
  CHECKOUT_TURNSTILE_FAILED_COPY,
  checkoutLoadFailureMessage,
  checkoutPayFailureMessage,
  readCheckoutServerError,
} from "@/lib/payments/checkout-errors";

describe("checkout error handling", () => {
  it("reads a Spanish server error from a JSON payload", () => {
    expect(readCheckoutServerError({ error: "No se pudo leer el checkout" })).toBe(
      "No se pudo leer el checkout",
    );
    expect(readCheckoutServerError({ error: "  " })).toBeNull();
    expect(readCheckoutServerError(null)).toBeNull();
  });

  it("keeps the public checkout silent on 401 and surfaces 500 server errors", () => {
    expect(checkoutLoadFailureMessage(401, "Sesión requerida")).toBeNull();
    expect(checkoutLoadFailureMessage(503, "Supabase no está configurado")).toBeNull();
    expect(checkoutLoadFailureMessage(500, "No se pudo leer el checkout")).toBe(
      "No se pudo leer el checkout",
    );
    expect(checkoutLoadFailureMessage(500, null)).toBe(CHECKOUT_LOAD_FAILED_COPY);
  });

  it("does not hide an authenticated 500 behind the sandbox session copy", () => {
    expect(checkoutPayFailureMessage(401)).toBe(CHECKOUT_SESSION_REQUIRED_COPY);
    expect(checkoutPayFailureMessage(500, "No se pudo crear el pago")).toBe("No se pudo crear el pago");
    expect(checkoutPayFailureMessage(500, null)).toBe(CHECKOUT_PAY_FAILED_COPY);
    expect(checkoutPayFailureMessage(503, "Bold no está configurado")).toBe(
      CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY,
    );
    expect(checkoutPayFailureMessage(500, "Bold no está configurado")).toBe(CHECKOUT_PAY_FAILED_COPY);
    expect(checkoutLoadFailureMessage(500, "Bold no está configurado")).toBe(CHECKOUT_LOAD_FAILED_COPY);
    expect(checkoutPayFailureMessage(409, "dossier_not_ready")).toBe(CHECKOUT_SANDBOX_WAITING_FOR_SESSION_COPY);
  });

  it("surfaces Turnstile and rate-limit failures instead of the sandbox session copy", () => {
    expect(checkoutPayFailureMessage(403, "No se pudo verificar el desafío antiabuso")).toBe(
      "No se pudo verificar el desafío antiabuso",
    );
    expect(checkoutPayFailureMessage(403, null)).toBe(CHECKOUT_TURNSTILE_FAILED_COPY);
    expect(checkoutPayFailureMessage(429, null)).toBe(CHECKOUT_RATE_LIMIT_COPY);
  });
});

