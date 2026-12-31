import { describe, expect, it } from "vitest";
import { assertLegalOutput, evaluateDiagnostic } from "@/lib/visa-engine/evaluate";
import type { ScanAnswers } from "@/lib/visa-engine/types";

const solid: ScanAnswers = {
  purpose: "tourism",
  durationDays: 12,
  companion: "solo",
  occupation: "employed",
  tenure: "2y_5y",
  funding: "self",
  ties: ["work", "family"],
  travelHistory: "latam",
  visaHistory: "first",
};

describe("v2 diagnostic engine", () => {
  it("evaluates a coherent profile as four solid pillars", () => {
    const result = evaluateDiagnostic(solid);
    expect(result.complete).toBe(true);
    expect(result.pillars).toHaveLength(4);
    expect(result.pillars.map((pillar) => pillar.name)).toEqual([
      "Propósito del viaje",
      "Arraigo en Colombia",
      "Solvencia financiera",
      "Historial y coherencia",
    ]);
    for (const pillar of result.pillars) {
      expect(["Sólido", "Por aclarar", "Punto sensible"]).toContain(pillar.label);
    }
    expect(result.pillars.every((pillar) => pillar.status === "solid")).toBe(true);
    expect(result.verdict.title).toMatch(/base sólida/);
    expect(result.questions).toHaveLength(3);
  });

  it("marks freelance ties and a prior refusal with word-only statuses", () => {
    const freelance = evaluateDiagnostic({ ...solid, occupation: "freelance" });
    expect(freelance.pillars.find((pillar) => pillar.id === "ties")?.label).toBe("Por aclarar");

    const refused = evaluateDiagnostic({ ...solid, visaHistory: "refused" });
    const businessStudent = evaluateDiagnostic({
      ...solid,
      purpose: "business",
      occupation: "student_other",
      durationDays: 70,
    });
    expect(businessStudent.pillars.find((pillar) => pillar.id === "purpose")?.status).toBe("sensitive");
    const longSelfFunded = evaluateDiagnostic({
      ...solid,
      occupation: "student_other",
      funding: "self",
      durationDays: 50,
    });
    expect(longSelfFunded.pillars.find((pillar) => pillar.id === "solvency")?.status).not.toBe("solid");
    expect(() => assertLegalOutput({ note: "tienes 80% de aprobación" })).toThrow(/legal language/);
    expect(refused.pillars.find((pillar) => pillar.id === "history")?.label).toBe("Punto sensible");
    expect(refused.questions[2]?.question).toMatch(/última solicitud/);
  });

  it("flags a long stay and a US host without using percentages", () => {
    const result = evaluateDiagnostic({
      ...solid,
      durationDays: 45,
      funding: "host_us",
    });
    expect(result.pillars.find((pillar) => pillar.id === "purpose")?.label).toBe("Por aclarar");
    expect(result.pillars.find((pillar) => pillar.id === "solvency")?.label).toBe("Por aclarar");
    const serialized = JSON.stringify(result);
    expect(serialized).not.toMatch(/%/);
    expect(serialized.toLowerCase()).not.toMatch(/aprobaci[oó]n/);
    expect(() => assertLegalOutput(result)).not.toThrow();
  });

  it("treats empty ties as a sensitive arraigo pillar", () => {
    const result = evaluateDiagnostic({ ...solid, ties: [] });
    expect(result.pillars.find((pillar) => pillar.id === "ties")?.label).toBe("Punto sensible");
  });
});
