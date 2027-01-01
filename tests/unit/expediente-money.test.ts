import { describe, expect, it } from "vitest";
import { formatPesos, parsePesos, pesosCursor } from "@/lib/expediente/money";

describe("income in pesos", () => {
  it("is written with dots and saved as a number", () => {
    for (const [value, text] of [[0, "0"], [950, "950"], [1423500, "1.423.500"], ["45000000", "45.000.000"], [45000000.5, "45.000.000"]] as const) {
      expect(formatPesos(value)).toBe(text);
    }
    for (const empty of ["", null, undefined, "DOES_NOT_APPLY"]) expect(formatPesos(empty)).toBe("");
    expect(parsePesos("1.423.5001")).toBe(14235001);
    expect(parsePesos("4.00")).toBe(400);
    expect(parsePesos("$ -")).toBeNull();
    expect(parsePesos("123456789012")).toBe(1234567890);
  });

  it("drops the cents of a pasted amount only", () => {
    for (const pasted of ["$ 4.000.000,50", "4,000,000.50", "4000000.5", "4.000.000", "4,000,000"]) expect(parsePesos(pasted, true)).toBe(4000000);
  });

  it("keeps the cursor next to the same digits", () => {
    expect(pesosCursor("4.000.000", 0)).toBe(9);
    expect(pesosCursor("14.000.000", 7)).toBe(1);
    expect(pesosCursor("4.000.000", 3)).toBe(5);
    expect(pesosCursor("", 0)).toBe(0);
  });
});
