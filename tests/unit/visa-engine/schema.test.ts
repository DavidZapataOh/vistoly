import { describe, expect, it } from "vitest";
import schema from "@/lib/visa-engine/schemas/us-b1b2.co.json";
import { cardsForAnswers, evaluateThermometer } from "@/lib/visa-engine/thermometer";
import { evaluateRules, evaluateWhen } from "@/lib/visa-engine/rules";
import type { VisaSchema } from "@/lib/visa-engine/types";

describe("esquema us-b1b2 Colombia", () => {
  it("tiene 10 tarjetas y 12 reglas con pregunta del cónsul y fuente", () => {
    expect(schema.cards).toHaveLength(10);
    expect(schema.rules).toHaveLength(12);
    for (const rule of schema.rules) {
      expect(rule.consulQuestionEs.length).toBeGreaterThan(8);
      expect(rule.source).toMatch(/travel\.state\.gov|9 FAM/);
    }
  });

  it("showIf oculta tarjetas que no aplican al motivo elegido", () => {
    const negocios = cardsForAnswers({ trip_purpose: "negocios", employment: "empleado" });
    expect(negocios.some((card) => card.id === "trip_payer")).toBe(false);
    expect(negocios.some((card) => card.id === "tenure")).toBe(true);

    const turismo = cardsForAnswers({ trip_purpose: "turismo", employment: "estudiante" });
    expect(turismo.some((card) => card.id === "trip_payer")).toBe(true);
    expect(turismo.some((card) => card.id === "tenure")).toBe(false);
  });

  it("evalúa la regla de ingresos contra duración", () => {
    expect(
      evaluateWhen("income_band == 'bajo' && trip_days > 30 && trip_payer == 'Yo'", {
        income_band: "bajo",
        trip_days: 45,
        trip_payer: "Yo",
      }),
    ).toBe(true);
  });

  it("las opciones de trip_days alcanzan las reglas de estadía larga", () => {
    const days = schema.cards.find((card) => card.id === "trip_days")?.options ?? [];
    expect(days.some((value) => Number(value) > 60)).toBe(true);
    expect(days.some((value) => Number(value) > 90)).toBe(true);

    const visa = schema as VisaSchema;
    const medical = evaluateRules(visa, { trip_purpose: "medico", trip_days: "90" });
    expect(medical.some((flag) => flag.ruleId === "medical_long_stay")).toBe(true);

    const tourism = evaluateThermometer({ trip_purpose: "turismo", trip_days: "120" });
    expect(tourism.flags.some((flag) => flag.ruleId === "duration_excessive_tourism")).toBe(true);
  });
});
