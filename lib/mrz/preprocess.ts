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

type Pixels = Pick<ImageData, "data" | "width" | "height">;

/** How light each pixel is next to its surroundings: paper is near 1 and ink well below, in light or in shade. */
function relativeLight({ data, width, height }: Pixels, radius: number): Float32Array {
  const gray = new Float32Array(width * height);
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      gray[p] = data[p * 4]! * 0.299 + data[p * 4 + 1]! * 0.587 + data[p * 4 + 2]! * 0.114;
      row += gray[p]!;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row;
    }
  }
  const mean = (x: number, y: number, reach: number) => {
    const top = Math.max(0, y - reach);
    const bottom = Math.min(height, y + reach + 1);
    const left = Math.max(0, x - reach);
    const right = Math.min(width, x + reach + 1);
    const sum =
      sums[bottom * (width + 1) + right]! - sums[top * (width + 1) + right]! - sums[bottom * (width + 1) + left]! + sums[top * (width + 1) + left]!;
    return sum / ((bottom - top) * (right - left));
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // The closest pixels are averaged too, because a dark photo is full of specks.
      gray[y * width + x] = mean(x, y, 1) / Math.max(1, mean(x, y, radius));
    }
  }
  return gray;
}

/** "flat" removes shadows; "plain" keeps the light as it is, which reads better in a dark and grainy photo. */
export type Recipe = "flat" | "plain";

function stretched({ data, width, height }: Pixels): Float32Array {
  const light = new Float32Array(width * height);
  let min = 255;
  let max = 0;
  for (let p = 0; p < light.length; p += 1) {
    const value = data[p * 4]! * 0.299 + data[p * 4 + 1]! * 0.587 + data[p * 4 + 2]! * 0.114;
    light[p] = value;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const range = Math.max(1, max - min);
  for (let p = 0; p < light.length; p += 1) light[p] = 0.55 + ((light[p]! - min) / range) * 0.37;
  return light;
}

/** Black letters on white paper. */
export function enhanceMrzImageData(image: ImageData, recipe: Recipe = "flat"): ImageData {
  const light = recipe === "flat" ? relativeLight(image, Math.round(image.width / 50)) : stretched(image);
  const output = new ImageData(image.width, image.height);
  for (let p = 0, i = 0; p < light.length; p += 1, i += 4) {
    const value = Math.max(0, Math.min(255, ((light[p]! - 0.55) / 0.37) * 255));
    output.data[i] = value;
    output.data[i + 1] = value;
    output.data[i + 2] = value;
    output.data[i + 3] = 255;
  }
  return output;
}

const MAX_TILT = 12;

/** Degrees the lines of text are turned. At the right angle the ink gathers in a few rows. */
export function textTilt(image: Pixels): number {
  const { width, height } = image;
  const light = relativeLight(image, Math.round(width / 50));
  const ink: number[] = [];
  for (let p = 0; p < light.length; p += 1) if (light[p]! < 0.8) ink.push(p);
  const gathered = (degrees: number) => {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const shift = Math.ceil(Math.abs(slope) * width);
    const rows = new Float64Array(height + shift * 2 + 1);
    for (const p of ink) rows[Math.round(Math.floor(p / width) - (p % width) * slope) + shift]! += 1;
    let score = 0;
    for (let y = 1; y < rows.length; y += 1) score += (rows[y]! - rows[y - 1]!) ** 2;
    return score;
  };
  const best = (from: number, to: number, step: number) => {
    let angle = 0;
    let top = -1;
    for (let degrees = from; degrees <= to; degrees += step) {
      const score = gathered(degrees);
      if (score > top) [angle, top] = [degrees, score];
    }
    return angle;
  };
  const rough = best(-MAX_TILT, MAX_TILT, 1);
  return best(rough - 1, rough + 1, 0.25);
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
const TILT_WIDTH = 520;

function drawCrop(source: HTMLCanvasElement, crop: GuideCrop, width: number, degrees: number): ImageData {
  const scale = width / crop.width;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.max(1, Math.round(crop.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  // Turns around the middle of the crop, so the ends of the lines come from the photo around it.
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((-degrees * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(source, -crop.x - crop.width / 2, -crop.y - crop.height / 2);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** The crop, straight and evenly lit, at a width that keeps letters near the size the reader was trained on. */
export function cropAndEnhance(
  source: HTMLCanvasElement,
  crop = mrzBandCrop(source.width, source.height),
  recipe: Recipe = "flat",
): HTMLCanvasElement {
  const image = drawCrop(source, crop, READ_WIDTH, textTilt(drawCrop(source, crop, TILT_WIDTH, 0)));
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d")!.putImageData(enhanceMrzImageData(image, recipe), 0, 0);
  return canvas;
}
