import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { CeacPagePayload } from "@/lib/ds160/ceac-pages";

export const PDF_VERIFICATION_HEADER =
  "Revisa cada campo antes de firmar en CEAC. Este documento no es el formulario oficial ni garantiza aprobación.";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 48;
const PETROL = rgb(11 / 255, 83 / 255, 81 / 255);
const INK = rgb(15 / 255, 28 / 255, 29 / 255);
const MUTED = rgb(91 / 255, 112 / 255, 111 / 255);
const MANGO = rgb(1, 178 / 255, 63 / 255);

/** The PDF font only has Latin letters, and one character outside of it, such as an emoji, would leave the traveler without the file. */
function printable(text: string, font: PDFFont): string {
  const supported = new Set(font.getCharacterSet());
  const clean = Array.from(text.replace(/\s+/g, " ").normalize("NFC"))
    .filter((char) => supported.has(char.codePointAt(0)!))
    .join("")
    .trim();
  const lostLetters = Array.from(text.normalize("NFC")).some((char) => /\p{L}/u.test(char) && !supported.has(char.codePointAt(0)!));
  return lostLetters ? `${clean} (cópialo desde Vistoly)`.trim() : clean;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = printable(text, font)
    .split(" ")
    .filter(Boolean)
    .flatMap((word) => {
      if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
      const room = Math.max(1, Math.floor(maxWidth / size));
      return word.match(new RegExp(`.{1,${room}}`, "gu")) ?? [word];
    });
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
  }
  if (current) lines.push(current);
  return lines;
}

function drawWrapped(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  x: number,
  y: number,
  maxWidth: number,
  color = INK,
): number {
  const lines = wrapText(text, font, size, maxWidth);
  let cursor = y;
  for (const line of lines) {
    page.drawText(line, { x, y: cursor, size, font, color });
    cursor -= size + 4;
  }
  return cursor;
}

export async function buildDs160VerificationPdf(input: {
  pages: CeacPagePayload[];
  travelerLabel?: string;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const contentWidth = PAGE_WIDTH - MARGIN * 2;

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const ensureSpace = (needed: number) => {
    if (y - needed >= MARGIN) return;
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };

  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 18, width: PAGE_WIDTH, height: 18, color: PETROL });
  y = PAGE_HEIGHT - 42;
  page.drawText("VISTOLY  ·  DS-160 VERIFICATION", {
    x: MARGIN,
    y,
    size: 11,
    font: bold,
    color: PETROL,
  });
  y -= 22;
  y = drawWrapped(page, PDF_VERIFICATION_HEADER, regular, 10, MARGIN, y, contentWidth, INK);
  y -= 8;
  if (input.travelerLabel) {
    page.drawText(input.travelerLabel, { x: MARGIN, y, size: 10, font: regular, color: MUTED });
    y -= 18;
  }
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_WIDTH - MARGIN, y },
    thickness: 1,
    color: MANGO,
  });
  y -= 24;

  for (const ceacPage of input.pages) {
    ensureSpace(72);
    page.drawText(ceacPage.titleEn.toUpperCase(), {
      x: MARGIN,
      y,
      size: 12,
      font: bold,
      color: PETROL,
    });
    y -= 14;
    page.drawText(ceacPage.titleEs, { x: MARGIN, y, size: 9, font: regular, color: MUTED });
    y -= 18;

    if (ceacPage.fields.length === 0) {
      ensureSpace(20);
      page.drawText("No captured fields on this CEAC page.", {
        x: MARGIN,
        y,
        size: 9,
        font: regular,
        color: MUTED,
      });
      y -= 20;
      continue;
    }

    for (const field of ceacPage.fields) {
      const value = field.valueEn || (field.sourceEs ? "Falta pasarlo a inglés en Vistoly" : "—");
      const labelLines = wrapText(field.ceacLabelEn, bold, 9, contentWidth);
      const valueLines = wrapText(value, bold, 11, contentWidth);
      const helperLines = wrapText(field.sourceEs ? `Escribiste: ${field.sourceEs}` : field.helperEs, regular, 8, contentWidth);
      const blockHeight = labelLines.length * 12 + valueLines.length * 14 + helperLines.length * 11 + 16;
      // A very long answer does not fit on one page, so it continues on the next.
      const pageRoom = PAGE_HEIGHT - MARGIN * 2;
      if (blockHeight <= pageRoom) ensureSpace(blockHeight);

      for (const line of labelLines) {
        ensureSpace(12);
        page.drawText(line, { x: MARGIN, y, size: 9, font: bold, color: MUTED });
        y -= 12;
      }
      for (const line of valueLines) {
        ensureSpace(14);
        page.drawText(line, { x: MARGIN, y, size: 11, font: bold, color: INK });
        y -= 14;
      }
      for (const line of helperLines) {
        ensureSpace(11);
        page.drawText(line, { x: MARGIN, y, size: 8, font: regular, color: MUTED });
        y -= 11;
      }
      y -= 10;
    }
    y -= 8;
  }

  ensureSpace(48);
  y = drawWrapped(
    page,
    "Preparer of Application: YES — VISTOLY. Relationship: TRAVEL AND VISA ASSISTANCE PLATFORM.",
    bold,
    10,
    MARGIN,
    y,
    contentWidth,
    PETROL,
  );

  return doc.save();
}
