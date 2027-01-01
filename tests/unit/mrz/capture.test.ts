import { describe, expect, it } from "vitest";
import {
  codeBand,
  createReadConsensus,
  frameToSource,
  looksLikeCodes,
  measureQuality,
  nextHint,
  photoBands,
} from "@/lib/mrz/capture";
import { textTilt } from "@/lib/mrz/preprocess";
import { buildTd3Lines, isCountryCode, parseTd3 } from "@/lib/mrz/parse";

function flat(width: number, height: number, paint: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set([paint(x, y), paint(x, y), paint(x, y), 255], (y * width + x) * 4);
  }
  return { data, width, height } as unknown as ImageData;
}

const GOOD = { dark: false, glare: false, blurry: false };

describe("passport capture", () => {
  it("reads the same area that the traveler sees inside the frame", () => {
    // Portrait phone showing a portrait stream: the video is cropped at both sides.
    const stage = { left: 0, top: 0, width: 390, height: 844 };
    const page = frameToSource({ left: 16, top: 300, width: 358, height: 252 }, stage, 1080, 1920);
    const scale = 844 / 1920;
    expect(page.x).toBe(Math.round((16 + (1080 * scale - 390) / 2) / scale));
    expect(page.y).toBe(Math.round(300 / scale));
    expect(page.width).toBe(Math.round(358 / scale));

    const band = codeBand(page, 1080, 1920);
    expect(band.y).toBeGreaterThan(page.y + page.height * 0.6);
    expect(band.y + band.height).toBeGreaterThan(page.y + page.height);
    expect(band.x).toBeLessThan(page.x);
  });

  it("never leaves the image", () => {
    const stage = { left: 0, top: 0, width: 300, height: 300 };
    const page = frameToSource({ left: -50, top: 200, width: 400, height: 200 }, stage, 600, 600);
    for (const crop of [page, codeBand(page, 600, 600), ...photoBands(600, 600)]) {
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.y).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.width).toBeLessThanOrEqual(600);
      expect(crop.y + crop.height).toBeLessThanOrEqual(600);
    }
  });

  it("finds how much the lines are turned, also under a shadow", () => {
    for (const degrees of [-6, 0, 4]) {
      const slope = Math.tan((degrees * Math.PI) / 180);
      const page = flat(520, 180, (x, y) => {
        const row = y - (x - 260) * slope;
        const ink = ((row > 60 && row < 74) || (row > 100 && row < 114)) && x % 12 < 7;
        return (ink ? 50 : 220) * (x > 300 ? 0.4 : 1);
      });
      expect(Math.abs(textTilt(page) - degrees)).toBeLessThanOrEqual(0.5);
    }
  });

  it("describes light and sharpness", () => {
    expect(measureQuality(flat(40, 20, () => 20)).dark).toBe(true);
    expect(measureQuality(flat(40, 20, (x) => (x < 10 ? 255 : 150))).glare).toBe(true);
    expect(measureQuality(flat(40, 20, () => 150)).blurry).toBe(true);
    expect(measureQuality(flat(40, 20, (x) => (x % 4 < 2 ? 40 : 210)))).toEqual(GOOD);
  });

  it("shows one useful hint at a time", () => {
    expect(nextHint({ ...GOOD, dark: true }, true, 0)).toBe("dark");
    expect(nextHint({ ...GOOD, glare: true }, false, 0)).toBe("glare");
    expect(nextHint(GOOD, true, 0)).toBe("steady");
    expect(nextHint(GOOD, true, 6)).toBe("closer");
    expect(nextHint(GOOD, false, 1)).toBe("place");
    expect(nextHint(GOOD, false, 6)).toBe("closer");
    expect(looksLikeCodes("P<COLRESTREPO<<LAURA<<<<<<<<<<<<<<<<")).toBe(true);
    expect(looksLikeCodes("REPUBLICA DE COLOMBIA")).toBe(false);
  });

  it("accepts a name only when frames agree", () => {
    const agree = createReadConsensus();
    expect(agree("RESTREPO<<LAURA")).toBeNull();
    expect(agree("RESTREP0<<LAURA")).toBeNull();
    expect(agree("RESTREPO<<LAURA")).toBe("RESTREPO<<LAURA");
  });

  it("restores a letter O that was read as zero in the passport number", () => {
    const [line1, line2] = buildTd3Lines({
      issuingState: "COL",
      surnames: "RESTREPO",
      givenNames: "LAURA",
      passportNumber: "AO123406",
      nationality: "COL",
      birthDateRaw: "900412",
      sex: "F",
      expiryDateRaw: "300915",
    });
    const parsed = parseTd3([line1, line2.replace("AO123406", "A0123406")], new Date("2026-12-31T00:00:00Z"));
    expect(parsed.ok).toBe(true);
    expect(parsed.fields?.passportNumber).toBe("AO123406");
  });
});

describe("a misread country", () => {
  const read = (state: string, nationality: string) =>
    parseTd3([`P<${state}RUIZ<<ANA<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<`.slice(0, 44), `LB989023<5${nationality}8408129F3204153<<<<<<<<<<<<<<00`]).fields;
  it("becomes the real one it looks like", () => {
    for (const code of ["OOL", "C0L", "CDL", "GOI", "COL"]) expect(read("COL", code)?.nationality).toBe("COL");
    expect(read("OOL", "COL")?.issuingState).toBe("COL");
    expect(read("OOL", "OOL")?.nationality).toBe("COL");
    expect(read("COL", "VEN")?.nationality).toBe("VEN");
  });
  it("is not invented when nothing looks like it", () => {
    expect(read("COL", "QQW")?.nationality).toBe("QQW");
    expect(isCountryCode("QQW")).toBe(false);
  });
});

describe("a letter read twice", () => {
  const lines = ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "LB989023<5UTO8408129F3204153<<<<<<<<<<<<<<00"];
  it("is joined when the check digits agree, and is never guessed", () => {
    expect(parseTd3(lines).ok).toBe(true);
    const doubled = parseTd3([lines[0]!, lines[1]!.replace("UTO8", "UTO08")]);
    expect(doubled).toMatchObject({ ok: true, fields: { birthDate: "1984-08-12", passportNumber: "LB989023" } });
    expect(parseTd3([lines[0]!, lines[1]!.replace("UTO8408129", "UTO08408128")]).ok).toBe(false);
  });
});
