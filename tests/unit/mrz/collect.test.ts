import { describe, expect, it, vi } from "vitest";
import { createCollector } from "@/lib/mrz/collect";
import { buildTd3Lines, parseTd3 } from "@/lib/mrz/parse";

const NOW = new Date("2027-01-01T00:00:00Z");
const LAURA = { issuingState: "COL", surnames: "RESTREPO GOMEZ", givenNames: "LAURA SOFIA", passportNumber: "AX123456", nationality: "COL", birthDateRaw: "900412", sex: "F", expiryDateRaw: "300915", personalNumber: "CC1000000001" };
const [NAMES, CODES] = buildTd3Lines(LAURA);
const read = (...lines: string[]) => parseTd3(lines.join("\n"), NOW);
const spoil = (line: string, at: number, text: string) => line.slice(0, at) + text + line.slice(at + text.length);

describe("one bad place in the photo no longer spoils the rest", () => {
  it("accepts a stain over the national number, which nobody is asked for", () => {
    const result = read(NAMES, spoil(CODES, 38, "K9"));
    expect(result.ok).toBe(true);
    expect(result.complete).toBe(false);
    expect(result.fields).toMatchObject({ surnames: "RESTREPO GOMEZ", givenNames: "LAURA SOFIA", passportNumber: "AX123456", birthDate: "1990-04-12", expiryDate: "2030-09-15", sex: "F" });
  });

  it("finds the lines between noise above, below and at both sides", () => {
    const result = read("AA  9 C", `9A ${NAMES}`, `E${CODES.slice(0, 41)}`, "AASE  99");
    expect(result.ok).toBe(true);
    expect(result.fields).toMatchObject({ surnames: "RESTREPO GOMEZ", passportNumber: "AX123456", nationality: "COL" });
  });

  it("never accepts a wrong number or date", () => {
    expect(read(NAMES, spoil(CODES, 4, "7")).ok).toBe(false);
    expect(read(NAMES, spoil(CODES, 15, "1")).ok).toBe(false);
    expect(read(NAMES, spoil(CODES, 23, "1")).ok).toBe(false);
  });
});

describe("what several frames show is joined", () => {
  it("takes the number from one frame and the dates from others", () => {
    const collector = createCollector();
    const noNumber = read(NAMES, spoil(CODES, 3, "77"));
    const noExpiry = read(NAMES, spoil(CODES, 23, "7"));
    collector.add(noNumber);
    expect(collector.read()).toBeNull();
    collector.add(noExpiry);
    expect(collector.read()).toBeNull();
    collector.add(noNumber);
    collector.add(noExpiry);
    expect(collector.read()).toMatchObject({ surnames: "RESTREPO GOMEZ", passportNumber: "AX123456", birthDate: "1990-04-12", expiryDate: "2030-09-15" });
  });

  it("waits until a name was seen twice, and the most seen one wins", () => {
    const collector = createCollector();
    collector.add(read(NAMES.replace("GOMEZ", "GOMEE"), CODES));
    expect(collector.read()).toBeNull();
    collector.add(read(NAMES, CODES));
    expect(collector.read()).toBeNull();
    collector.add(read(NAMES, CODES));
    expect(collector.read()?.surnames).toBe("RESTREPO GOMEZ");
  });

  it("leaves the sex for the traveler when a photo does not show it", () => {
    const collector = createCollector();
    const noSex = read(NAMES, spoil(CODES, 20, "H"));
    collector.add(noSex);
    collector.add(noSex);
    expect(collector.read()).toBeNull();
    expect(collector.read(true)).toMatchObject({ passportNumber: "AX123456", sex: "" });
  });

  it("never mixes two passports of the same family", () => {
    const collector = createCollector();
    const other = buildTd3Lines({ ...LAURA, givenNames: "MATEO", passportNumber: "AY654321", birthDateRaw: "150203", sex: "M", expiryDateRaw: "290101" });
    collector.add(read(NAMES, CODES));
    collector.add(read(...other));
    expect(collector.read()).toBeNull();
    collector.add(read(...other));
    expect(collector.read()).toMatchObject({ givenNames: "MATEO", passportNumber: "AY654321", birthDate: "2015-02-03", sex: "M" });
  });
});

describe("a reader that does not load", () => {
  it("ends with an error, never with an endless wait", async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    let arrive: (worker: unknown) => void = () => undefined;
    vi.doMock("tesseract.js", () => ({ createWorker: () => new Promise((resolve) => (arrive = resolve)) }));
    const { createMrzReader } = await import("@/lib/mrz/ocr");
    const failed = createMrzReader().then(() => "loaded", () => "failed");
    await vi.advanceTimersByTimeAsync(46_000);
    expect(await failed).toBe("failed");
    arrive({ terminate });
    await vi.advanceTimersByTimeAsync(1);
    expect(terminate).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("fails at once when a file is missing", async () => {
    vi.resetModules();
    vi.doMock("tesseract.js", () => ({
      createWorker: (_: string, __: number, options: { errorHandler: (reason: string) => void }) => {
        queueMicrotask(() => options.errorHandler("404"));
        return new Promise(() => undefined);
      },
    }));
    const { createMrzReader } = await import("@/lib/mrz/ocr");
    await expect(createMrzReader()).rejects.toThrow("404");
  });
});
