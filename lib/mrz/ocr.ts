import { parseTd3, type Td3ParseResult } from "@/lib/mrz/parse";
import { cropAndEnhance } from "@/lib/mrz/preprocess";

export type MrzOcrResult = Td3ParseResult & {
  confidence: number;
  rawText: string;
};

const LOW_CONFIDENCE = 55;

export async function recognizeMrzFromCanvas(source: HTMLCanvasElement): Promise<MrzOcrResult> {
  const prepared = cropAndEnhance(source);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/tesseract-core-simd-lstm.wasm.js",
  });
  try {
    await worker.setParameters({
      tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
      preserve_interword_spaces: "1",
    });
    const result = await worker.recognize(prepared);
    const rawText = result.data.text ?? "";
    const confidence = typeof result.data.confidence === "number" ? result.data.confidence : 0;
    const parsed = parseTd3(rawText);
    if (!parsed.ok || confidence < LOW_CONFIDENCE) {
      return {
        ...parsed,
        ok: false,
        errors: parsed.ok ? ["OCR confidence is too low"] : parsed.errors,
        confidence,
        rawText,
      };
    }
    return { ...parsed, confidence, rawText };
  } finally {
    await worker.terminate();
  }
}

export async function canvasFromFile(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(bitmap, 0, 0);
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
