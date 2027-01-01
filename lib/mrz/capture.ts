import type { GuideCrop } from "@/lib/mrz/preprocess";

type Box = { left: number; top: number; width: number; height: number };

/** Share of the passport data page (88 mm tall) taken by the two code lines, plus room for a loose fit. */
const CODE_BAND_SHARE = 0.36;

function clampCrop(crop: GuideCrop, width: number, height: number): GuideCrop {
  const x = Math.min(Math.max(0, Math.round(crop.x)), width - 1);
  const y = Math.min(Math.max(0, Math.round(crop.y)), height - 1);
  return {
    x,
    y,
    width: Math.max(1, Math.min(Math.round(crop.width), width - x)),
    height: Math.max(1, Math.min(Math.round(crop.height), height - y)),
  };
}

/** Maps the on-screen frame to source pixels of a video painted with `object-fit: cover`. */
export function frameToSource(frame: Box, stage: Box, videoWidth: number, videoHeight: number): GuideCrop {
  const scale = Math.max(stage.width / videoWidth, stage.height / videoHeight);
  const offsetX = (videoWidth * scale - stage.width) / 2;
  const offsetY = (videoHeight * scale - stage.height) / 2;
  return clampCrop(
    {
      x: (frame.left - stage.left + offsetX) / scale,
      y: (frame.top - stage.top + offsetY) / scale,
      width: frame.width / scale,
      height: frame.height / scale,
    },
    videoWidth,
    videoHeight,
  );
}

/** The strip of the framed page that holds the two code lines, slightly larger than the page edge. */
export function codeBand(page: GuideCrop, sourceWidth: number, sourceHeight: number): GuideCrop {
  const marginX = page.width * 0.03;
  const height = page.height * CODE_BAND_SHARE;
  return clampCrop(
    {
      x: page.x - marginX,
      y: page.y + page.height - height,
      width: page.width + marginX * 2,
      height: height + page.height * 0.05,
    },
    sourceWidth,
    sourceHeight,
  );
}

/** Regions to try on a still photo, where the framing is unknown. */
export function photoBands(width: number, height: number): GuideCrop[] {
  // A passport page is 1.42 times as wide as it is tall, so a wider photo has empty sides.
  const used = Math.min(width, height * 1.42);
  const x = (width - used) / 2;
  return [
    { x, y: height * 0.66, width: used, height: height * 0.34 },
    { x, y: height * 0.45, width: used, height: height * 0.4 },
    { x: 0, y: 0, width, height },
  ].map((crop) => clampCrop(crop, width, height));
}

export type FrameQuality = { dark: boolean; glare: boolean; blurry: boolean };

/** Cheap checks that only choose the hint shown to the traveler. They never block a read. */
export function measureQuality(image: Pick<ImageData, "data" | "width" | "height">): FrameQuality {
  const { data, width, height } = image;
  const gray = new Float32Array(width * height);
  let sum = 0;
  let blown = 0;
  for (let i = 0, p = 0; p < gray.length; i += 4, p += 1) {
    const value = data[i]! * 0.299 + data[i + 1]! * 0.587 + data[i + 2]! * 0.114;
    gray[p] = value;
    sum += value;
    if (value >= 250) blown += 1;
  }
  let edges = 0;
  let edgesSquared = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const p = y * width + x;
      const value = 4 * gray[p]! - gray[p - 1]! - gray[p + 1]! - gray[p - width]! - gray[p + width]!;
      edges += value;
      edgesSquared += value * value;
      count += 1;
    }
  }
  const mean = sum / Math.max(1, gray.length);
  const variance = count > 0 ? edgesSquared / count - (edges / count) ** 2 : 0;
  return { dark: mean < 55, glare: blown / Math.max(1, gray.length) > 0.12, blurry: variance < 60 };
}

export type ScanHint = "place" | "closer" | "dark" | "glare" | "steady";

export const SCAN_HINTS: Record<ScanHint, string> = {
  place: "Pon la página de la foto en el marco",
  closer: "Acércalo hasta llenar el marco",
  dark: "Busca un lugar con más luz",
  glare: "Hay un reflejo. Inclínalo un poco",
  steady: "Casi. No lo muevas",
};

/**
 * One hint at a time: light first, then distance, then stillness.
 * `failedReads` counts frames in a row that were not verified, with or without visible codes.
 */
export function nextHint(quality: FrameQuality, codesSeen: boolean, failedReads: number): ScanHint {
  if (quality.dark) return "dark";
  if (codesSeen && failedReads < 4) return "steady";
  if (quality.glare) return "glare";
  if (failedReads < 4) return "place";
  return quality.blurry ? "steady" : "closer";
}

/** True when the text contains at least one line that looks like passport codes. */
export function looksLikeCodes(text: string): boolean {
  return text.split("\n").some((line) => {
    const compact = line.replace(/\s/g, "");
    return compact.length >= 30 && (compact.includes("<<") || /\d{6}/.test(compact));
  });
}

/**
 * Check digits do not cover the name, the sex or the country. They are accepted when two verified
 * frames agree, or by majority after four, so one misread letter is not saved.
 */
export function createReadConsensus() {
  const counts = new Map<string, number>();
  let total = 0;
  return (reading: string): string | null => {
    const count = (counts.get(reading) ?? 0) + 1;
    counts.set(reading, count);
    total += 1;
    if (count >= 2) return reading;
    if (total < 4) return null;
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  };
}
