import { describe, expect, it } from "vitest";
import { invalidDataCopy, missingDataCopy, reviewIssueCopy } from "@/lib/expediente/review-summary";

describe("review issue copy", () => {
  it("uses singular and plural for missing and invalid answers", () => {
    expect(missingDataCopy(1)).toBe("Falta 1 dato");
    expect(missingDataCopy(3)).toBe("Faltan 3 datos");
    expect(invalidDataCopy(1)).toBe("1 dato con formato incorrecto");
    expect(invalidDataCopy(2)).toBe("2 datos con formato incorrecto");
    expect(reviewIssueCopy(1, 1)).toBe("Falta 1 dato. 1 dato con formato incorrecto");
  });
});
