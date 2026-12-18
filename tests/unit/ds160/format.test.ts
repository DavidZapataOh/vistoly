import { describe, expect, it } from "vitest";
import { formatCeacDate, formatCeacText, formatCeacValue, transliterateToAscii } from "@/lib/ds160/format";

describe("CEAC English formatting", () => {
  it("transliterates Spanish accents and ñ to uppercase ASCII", () => {
    expect(transliterateToAscii("Muñoz Peña")).toBe("Munoz Pena");
    expect(formatCeacText("  josé  maría  ñáñez ")).toBe("JOSE MARIA NANEZ");
  });

  it("converts ISO dates to CEAC DD-MMM-YYYY", () => {
    expect(formatCeacDate("1990-04-12")).toBe("12-APR-1990");
    expect(formatCeacValue("2032-04-15", { type: "date" })).toBe("15-APR-2032");
  });

  it("collapses whitespace, strips unsupported characters, and truncates", () => {
    expect(formatCeacText("Calle 10 # 20-30")).toBe("CALLE 10 20-30");
    expect(formatCeacText("ABCDEFGHIJ", 6)).toBe("ABCDEF");
    expect(formatCeacValue("yes")).toBe("YES");
    expect(formatCeacValue(false)).toBe("NO");
  });
});
