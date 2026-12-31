export type GuideCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function mrzBandCrop(width: number, height: number): GuideCrop {
  const bandHeight = Math.max(48, Math.round(height * 0.28));
  const insetX = Math.round(width * 0.04);
  return {
    x: insetX,
    y: Math.max(0, height - bandHeight - Math.round(height * 0.04)),
    width: Math.max(1, width - insetX * 2),
    height: bandHeight,
  };
}

export function enhanceMrzImageData(image: ImageData): ImageData {
  const { data, width, height } = image;
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    gray[p] = Math.round(data[i]! * 0.299 + data[i + 1]! * 0.587 + data[i + 2]! * 0.114);
  }

  let min = 255;
  let max = 0;
  for (const value of gray) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = Math.max(1, max - min);
  const output = new ImageData(width, height);
  for (let p = 0, i = 0; p < gray.length; p += 1, i += 4) {
    const stretched = Math.round(((gray[p]! - min) / range) * 255);
    const contrasted = stretched < 140 ? Math.max(0, stretched - 18) : Math.min(255, stretched + 18);
    output.data[i] = contrasted;
    output.data[i + 1] = contrasted;
    output.data[i + 2] = contrasted;
    output.data[i + 3] = 255;
  }
  return output;
}

export async function canvasFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

const READ_WIDTH = 1300;

export function cropAndEnhance(source: HTMLCanvasElement, crop = mrzBandCrop(source.width, source.height)): HTMLCanvasElement {
  // Both code lines fill about this width, which keeps letters near the size the reader was trained on.
  const scale = READ_WIDTH / crop.width;
  const canvas = document.createElement("canvas");
  canvas.width = READ_WIDTH;
  canvas.height = Math.max(1, Math.round(crop.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  ctx.putImageData(enhanceMrzImageData(image), 0, 0);
  return canvas;
}
