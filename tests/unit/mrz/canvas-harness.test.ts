import { afterEach, describe, expect, it, vi } from "vitest";
import { cropAndEnhance, enhanceMrzImageData, mrzBandCrop } from "@/lib/mrz/preprocess";
import { buildTd3Lines } from "@/lib/mrz/parse";

class FakeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

function fixtureCanvas(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const shade = (i / 4) % 2 === 0 ? 30 : 220;
    pixels[i] = shade;
    pixels[i + 1] = shade;
    pixels[i + 2] = shade;
    pixels[i + 3] = 255;
  }
  return {
    width,
    height,
    getContext() {
      return {
        drawImage() {},
        fillRect() {},
        translate() {},
        rotate() {},
        scale() {},
        getImageData(_x: number, _y: number, w: number, h: number) {
          return w === width && h === height ? { data: pixels, width, height } : new FakeImageData(w, h);
        },
        putImageData() {},
      };
    },
  };
}

describe("MRZ canvas harness", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("crops the passport band and stretches contrast on a fixture image", () => {
    const crop = mrzBandCrop(400, 300);
    expect(crop.y).toBeGreaterThan(0);
    expect(crop.width).toBeLessThan(400);

    const image = new FakeImageData(2, 1);
    image.data.set([10, 10, 10, 255, 240, 240, 240, 255]);
    vi.stubGlobal("ImageData", FakeImageData);
    const enhanced = enhanceMrzImageData(image as unknown as ImageData, "plain");
    expect(enhanced.data[0]).toBeLessThan(enhanced.data[4] ?? 0);

    // Half the paper is in shade, and both halves end up as white paper with black ink.
    const shaded = new FakeImageData(200, 40);
    for (let p = 0; p < 200 * 40; p += 1) {
      const value = (p % 40 < 4 ? 40 : 220) * (p % 200 < 100 ? 1 : 0.4);
      shaded.data.set([value, value, value, 255], p * 4);
    }
    const even = enhanceMrzImageData(shaded as unknown as ImageData);
    for (const column of [0, 160]) {
      expect(even.data[(20 * 200 + column + 2) * 4]).toBeLessThan(60);
      expect(even.data[(20 * 200 + column + 20) * 4]).toBeGreaterThan(200);
    }
  });

  it("recognizes a fixture MRZ through the OCR boundary", async () => {
    const [line1, line2] = buildTd3Lines({
      issuingState: "COL",
      surnames: "RESTREPO",
      givenNames: "VALENTINA",
      passportNumber: "AX1234567",
      nationality: "COL",
      birthDateRaw: "900101",
      sex: "F",
      expiryDateRaw: "300101",
      personalNumber: "",
    });
    vi.stubGlobal("ImageData", FakeImageData);
    vi.stubGlobal("document", {
      createElement: () => fixtureCanvas(80, 40),
    });
    vi.doMock("tesseract.js", () => ({
      createWorker: async () => ({
        setParameters: async () => undefined,
        recognize: async () => ({ data: { text: `${line1}\n${line2}`, confidence: 91 } }),
        terminate: async () => undefined,
      }),
    }));
    const { createMrzReader } = await import("@/lib/mrz/ocr");
    const reader = await createMrzReader();
    const source = fixtureCanvas(400, 280);
    const cropped = cropAndEnhance(source as unknown as HTMLCanvasElement);
    expect(cropped.width).toBeGreaterThan(mrzBandCrop(400, 280).width);
    const result = await reader.read(source as unknown as HTMLCanvasElement);
    expect(result.ok).toBe(true);
    expect(result.fields?.surnames).toBe("RESTREPO");
    expect(result.confidence).toBe(91);
  });

  it("rejects a low-confidence OCR read and builds canvases from video and files", async () => {
    vi.stubGlobal("ImageData", FakeImageData);
    vi.stubGlobal("document", {
      createElement: () => fixtureCanvas(80, 40),
    });
    vi.stubGlobal("createImageBitmap", async () => ({ width: 120, height: 80, close() {} }));
    vi.doMock("tesseract.js", () => ({
      createWorker: async () => ({
        setParameters: async () => undefined,
        recognize: async () => ({ data: { text: "NO MRZ", confidence: 20 } }),
        terminate: async () => undefined,
      }),
    }));
    const ocr = await import("@/lib/mrz/ocr");
    const low = await ocr.readPhoto(await ocr.createMrzReader(), [fixtureCanvas(400, 280) as unknown as HTMLCanvasElement]);
    expect(low.ok).toBe(false);
    expect(low.confidence).toBe(20);

    const video = { videoWidth: 640, videoHeight: 360 } as HTMLVideoElement;
    const fromVideo = ocr.canvasFromVideo(video);
    expect(fromVideo.width).toBe(640);

    const file = new File([new Uint8Array([1, 2, 3])], "passport.png", { type: "image/png" });
    const fromFile = await ocr.canvasFromFile(file);
    expect(fromFile.width).toBe(120);
  });
});
