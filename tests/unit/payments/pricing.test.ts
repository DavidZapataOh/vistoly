import { describe, expect, it } from "vitest";
import { landingCalculatorTotal, quoteFromMembers, quoteFromPeopleCount, PricingError } from "@/lib/payments/pricing";
import { quoteIgnoringClientAmount } from "@/lib/payments/orders";

describe("precios Opción A", () => {
  it.each([1, 2, 3, 4, 5, 6])("grupo de %i personas coincide con la calculadora de la landing", (people) => {
    const quote = quoteFromPeopleCount({ groupId: "g", people });
    expect(quote.serviceTotalCop).toBe(landingCalculatorTotal(people, false));
    expect(quote.consularFeeUsd).toBe(185 * people);
    expect(quote.firstPersonCop).toBe(199000);
  });

  it("grupo de 3 → COP 497.000 y USD 555 aparte", () => {
    const quote = quoteFromPeopleCount({ groupId: "familia", people: 3 });
    expect(quote.serviceTotalCop).toBe(497_000);
    expect(quote.consularFeeUsd).toBe(555);
  });

  it("grupo de 6 → COP 944.000; 7 personas se rechaza", () => {
    expect(quoteFromPeopleCount({ groupId: "g", people: 6 }).serviceTotalCop).toBe(944_000);
    expect(() => quoteFromPeopleCount({ groupId: "g", people: 7 })).toThrow(PricingError);
    expect(() => quoteFromPeopleCount({ groupId: "g", people: 0 })).toThrow(PricingError);
  });

  it("segundo intento deja el servicio en COP 0 para esa persona", () => {
    const solo = quoteFromMembers({
      groupId: "g",
      members: [{ isSecondAttempt: true }],
    });
    expect(solo.serviceTotalCop).toBe(0);
    expect(solo.secondAttempt).toBe(true);

    const grupo = quoteFromMembers({
      groupId: "g",
      members: [{ isSecondAttempt: false }, { isSecondAttempt: true }, { isSecondAttempt: false }],
    });
    expect(grupo.serviceTotalCop).toBe(199_000 + 149_000);
  });

  it("un monto enviado por el cliente se ignora", () => {
    const quote = quoteIgnoringClientAmount("g", 3, { amountCop: 1, amount: 1, total: 1 });
    expect(quote.serviceTotalCop).toBe(497_000);
    const again = quoteFromPeopleCount({ groupId: "g", people: 2, clientAmountCop: 50 });
    expect(again.serviceTotalCop).toBe(348_000);
  });

  it("el radar es COP 100.000 fijos por grupo, aparte de la tasa consular", () => {
    const quote = quoteFromPeopleCount({ groupId: "g", people: 4, includeRadar: true });
    expect(quote.radarFeeCop).toBe(100_000);
    expect(quote.radarTotalCop).toBe(100_000);
    expect(quote.serviceTotalCop).toBe(199_000 + 3 * 149_000);
    expect(quote.consularFeeUsd).toBe(740);
  });
});
