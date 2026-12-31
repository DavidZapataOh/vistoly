import { describe, expect, it } from "vitest";
import { extractTd3Lines, normalizeMrzLine, parseTd3 } from "@/lib/mrz/parse";

describe("MRZ line extraction", () => {
  it("normalizes OCR noise and rejects a single short line", () => {
    expect(normalizeMrzLine("p<col «ana»")).toBe("P<COL<ANA");
    expect(extractTd3Lines("TOO SHORT")).toBeNull();
    expect(parseTd3("TOO SHORT").ok).toBe(false);
  });

  it("splits one concatenated 88-character MRZ and pads a short second line", () => {
    const line1 = "P<COLRESTREPO<<VALENTINA<<<<<<<<<<<<<<<<<<<<";
    const line2 = "AX12345670COL9001011F3001012<<<<<<<<<<<<<<04";
    const joined = extractTd3Lines(`${line1}${line2}`);
    expect(joined?.[0]).toHaveLength(44);
    expect(joined?.[1]).toHaveLength(44);

    const padded = extractTd3Lines([line1, line2.slice(0, 40)]);
    expect(padded?.[1]).toHaveLength(44);
    expect(padded?.[1]?.endsWith("<")).toBe(true);
  });
});
