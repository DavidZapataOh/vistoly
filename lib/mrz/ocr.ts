import { photoBands } from "@/lib/mrz/capture";
import { parseTd3, type Td3ParseResult } from "@/lib/mrz/parse";
import { cropAndEnhance, type GuideCrop, type Recipe } from "@/lib/mrz/preprocess";

export type MrzOcrResult = Td3ParseResult & {
  confidence: number;
  rawText: string;
};

export type MrzReader = {
  read: (source: HTMLCanvasElement, crop?: GuideCrop, recipe?: Recipe) => Promise<MrzOcrResult>;
  close: () => Promise<void>;
};

const LOW_CONFIDENCE = 55;

/** Keeps one worker alive for the whole scan. Every file is served by us, so nothing is fetched elsewhere. */
export async function createMrzReader(): Promise<MrzReader> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("mrz", 1, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/tesseract-core-simd-lstm.wasm.js",
    langPath: "/ocr",
  });
  await worker.setParameters({
    tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
    // One uniform block of text: the two code lines.
    tessedit_pageseg_mode: "6" as never,
    preserve_interword_spaces: "1",
  });
  return {
    async read(source, crop, recipe) {
      const result = await worker.recognize(cropAndEnhance(source, crop, recipe));
      const rawText = result.data.text ?? "";
      const confidence = typeof result.data.confidence === "number" ? result.data.confidence : 0;
      const parsed = parseTd3(rawText);
      if (parsed.ok && confidence < LOW_CONFIDENCE) {
        return { ...parsed, ok: false, errors: ["OCR confidence is too low"], confidence, rawText };
      }
      return { ...parsed, confidence, rawText };
    },
    async close() {
      await worker.terminate();
    },
  };
}

/** Reads photos of the same page: first the framed codes in each one, then the likely regions of the last. */
export async function readPhoto(reader: MrzReader, photos: HTMLCanvasElement[], first?: GuideCrop): Promise<MrzOcrResult> {
  let last: MrzOcrResult | null = null;
  for (const recipe of first ? (["flat", "plain"] as const) : []) {
    for (const photo of photos) {
      last = await reader.read(photo, first, recipe);
      if (last.ok) return last;
    }
  }
  const photo = photos[photos.length - 1]!;
  // The framed page is upright. A photo from the gallery may lie on its side or upside down.
  for (const turns of first ? [0] : [0, 1, 3, 2]) {
    const upright = turns === 0 ? photo : turned(photo, turns);
    for (const crop of photoBands(upright.width, upright.height)) {
      for (const recipe of ["flat", "plain"] as const) {
        last = await reader.read(upright, crop, recipe);
        if (last.ok) return last;
      }
    }
  }
  return last!;
}

function turned(source: HTMLCanvasElement, quarterTurns: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const sideways = quarterTurns % 2 === 1;
  canvas.width = sideways ? source.height : source.width;
  canvas.height = sideways ? source.width : source.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((quarterTurns * Math.PI) / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

const MAX_PHOTO_SIDE = 2400;

export async function canvasFromFile(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export function canvasFromVideo(video: HTMLVideoElement): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth || 1280;
  canvas.height = video.videoHeight || 720;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function cropCanvas(source: HTMLCanvasElement, crop: GuideCrop): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = crop.width;
  canvas.height = crop.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
  return canvas;
}
