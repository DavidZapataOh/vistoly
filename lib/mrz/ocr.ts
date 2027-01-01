import { photoBands } from "@/lib/mrz/capture";
import { createCollector, type CollectedFields, type Collector } from "@/lib/mrz/collect";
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

/** What a slow phone network needs for the 3 MB of the reader. After that, it is not coming. */
const LOAD_LIMIT_MS = 45_000;
const READ_LIMIT_MS = 15_000;

class ReaderError extends Error {}

/** The library leaves its promises open forever when a file does not arrive, so every wait has an end here. */
function withLimit<T>(work: Promise<T>, ms: number, broken: Promise<never>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ReaderError("timeout")), ms);
  });
  return Promise.race([work, limit, broken]).finally(() => clearTimeout(timer));
}

/** Keeps one worker alive for the whole scan. Every file is served by us, so nothing is fetched elsewhere. */
export async function createMrzReader(): Promise<MrzReader> {
  const { createWorker } = await import("tesseract.js");
  let fail: (reason: unknown) => void = () => undefined;
  const broken = new Promise<never>((_, reject) => {
    fail = (reason) => reject(new ReaderError(String(reason)));
  });
  broken.catch(() => undefined);
  const loading = createWorker("mrz", 1, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/tesseract-core-simd-lstm.wasm.js",
    langPath: "/ocr",
    // The browser already keeps the file. A second copy in its database can be damaged or locked.
    cacheMethod: "none",
    errorHandler: fail,
  });
  let worker: Awaited<typeof loading>;
  try {
    worker = await withLimit(loading, LOAD_LIMIT_MS, broken);
  } catch (error) {
    void loading.then((late) => late.terminate()).catch(() => undefined);
    throw error;
  }
  await worker.setParameters({
    tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
    // One uniform block of text: the two code lines.
    tessedit_pageseg_mode: "6" as never,
    preserve_interword_spaces: "1",
  });
  return {
    async read(source, crop, recipe) {
      const result = await withLimit(worker.recognize(cropAndEnhance(source, crop, recipe)), READ_LIMIT_MS, broken);
      const rawText = result.data.text ?? "";
      const confidence = typeof result.data.confidence === "number" ? result.data.confidence : 0;
      // The check digits say whether it was read well. The confidence of the reader also counts every stain around.
      return { ...parseTd3(rawText), confidence, rawText };
    },
    async close() {
      await worker.terminate();
    },
  };
}

/** Nobody waits longer than this for one photo. */
const PHOTO_LIMIT_MS = 9_000;
/** A photo from the gallery can have the page anywhere and in any direction. */
const GALLERY_LIMIT_MS = 20_000;

/** Reads photos of the same page and joins what each one shows: first the framed codes, then the likely regions of the last. */
export async function readPhoto(reader: MrzReader, photos: HTMLCanvasElement[], first?: GuideCrop, collector: Collector = createCollector()): Promise<CollectedFields | null> {
  const end = performance.now() + (first ? PHOTO_LIMIT_MS : GALLERY_LIMIT_MS);
  const photo = photos[photos.length - 1]!;
  const tries: Array<() => [HTMLCanvasElement, GuideCrop, Recipe]> = [];
  for (const recipe of first ? (["flat", "plain"] as const) : []) for (const shot of photos) tries.push(() => [shot, first!, recipe]);
  // The framed page is upright. A photo from the gallery may lie on its side or upside down.
  const sides = new Map<number, HTMLCanvasElement>();
  const side = (turns: number) => {
    if (!sides.has(turns)) sides.set(turns, turns === 0 ? photo : turned(photo, turns));
    return sides.get(turns)!;
  };
  for (const recipe of ["flat", "plain"] as const) {
    for (const turns of first ? [0] : [0, 1, 3, 2]) {
      for (const band of [0, 1, 2]) tries.push(() => [side(turns), photoBands(side(turns).width, side(turns).height)[band]!, recipe]);
    }
  }
  for (const next of tries) {
    collector.add(await reader.read(...next()));
    const fields = collector.read();
    if (fields) return fields;
    if (performance.now() > end) break;
  }
  return collector.read(true);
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
