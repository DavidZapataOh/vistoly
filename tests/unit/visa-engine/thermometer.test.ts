import { describe, expect, it } from "vitest";
import { evaluateThermometer, assertLegalOutput } from "@/lib/visa-engine/thermometer";
import type { Answers } from "@/lib/visa-engine/types";

const contradiction: Answers = {
  trip_purpose: "turismo",
  visa_history: "nunca",
  employment: "empleado",
  tenure: "mas_3",
  income_band: "bajo",
  trip_payer: "Yo",
  trip_days: 45,
  prior_travel: "nunca",
  ties_home: "trabajo",
  lodging: "hotel",
};

describe("Termómetro us-b1b2", () => {
  it("ingreso bajo, viaje de más de 30 días pagado por la misma persona levanta bandera roja", () => {
    const result = evaluateThermometer(contradiction);
    const flag = result.flags.find((item) => item.ruleId === "income_vs_duration");
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe("roja");
    expect(flag?.axis).toBe("coherencia");
    expect(flag?.consulQuestionEs).toMatch(/30 días/);
    expect(result.axes.coherencia.word).toBe("Revisar");
  });

  it("corregir la duración resuelve la bandera y el eje sube de palabra", () => {
    const before = evaluateThermometer(contradiction);
    const after = evaluateThermometer({ ...contradiction, trip_days: 15 });
    expect(before.flags.some((flag) => flag.ruleId === "income_vs_duration")).toBe(true);
    expect(after.flags.some((flag) => flag.ruleId === "income_vs_duration")).toBe(false);
    const rank = { Revisar: 0, Mejorable: 1, Sólido: 2 } as const;
    expect(rank[after.axes.coherencia.word]).toBeGreaterThan(rank[before.axes.coherencia.word]);
    expect(rank[after.axes.plan_viaje.word]).toBeGreaterThanOrEqual(rank[before.axes.plan_viaje.word]);
  });

  it("solo emite las palabras Sólido, Mejorable o Revisar", () => {
    const result = evaluateThermometer(contradiction);
    for (const axis of Object.values(result.axes)) {
      expect(["Sólido", "Mejorable", "Revisar"]).toContain(axis.word);
    }
  });

  it("ninguna salida del motor contiene porcentajes ni la palabra aprobación", () => {
    const samples: Answers[] = [
      contradiction,
      { ...contradiction, trip_days: 15, income_band: "alto" },
      { trip_purpose: "negocios", employment: "negocio", income_band: "alto", trip_days: 7 },
    ];
    for (const answers of samples) {
      const result = evaluateThermometer(answers);
      const serialized = JSON.stringify(result);
      expect(serialized).not.toMatch(/%/);
      expect(serialized.toLowerCase()).not.toMatch(/aprobaci[oó]n/);
      expect(serialized.toLowerCase()).not.toContain("probabilidad de aprobación");
      expect(() => assertLegalOutput(result)).not.toThrow();
    }
  });
});
