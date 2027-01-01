const ACCENT_MAP: Record<string, string> = {
  Á: "A",
  À: "A",
  Ä: "A",
  Â: "A",
  Ã: "A",
  É: "E",
  È: "E",
  Ë: "E",
  Ê: "E",
  Í: "I",
  Ì: "I",
  Ï: "I",
  Î: "I",
  Ó: "O",
  Ò: "O",
  Ö: "O",
  Ô: "O",
  Õ: "O",
  Ú: "U",
  Ù: "U",
  Ü: "U",
  Û: "U",
  Ñ: "N",
  Ç: "C",
  á: "a",
  à: "a",
  ä: "a",
  â: "a",
  ã: "a",
  é: "e",
  è: "e",
  ë: "e",
  ê: "e",
  í: "i",
  ì: "i",
  ï: "i",
  î: "i",
  ó: "o",
  ò: "o",
  ö: "o",
  ô: "o",
  õ: "o",
  ú: "u",
  ù: "u",
  ü: "u",
  û: "u",
  ñ: "n",
  ç: "c",
  // Letters and signs that do not break down into a plain one. Phones type most of these on their own.
  ß: "ss",
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  ı: "i",
  "’": "'",
  "‘": "'",
  "´": "'",
  "`": "'",
  "–": "-",
  "—": "-",
  "°": "o",
  "&": " AND ",
  "%": " PERCENT ",
  // The DS-160 refuses slashes.
  "/": "-",
};

const CEAC_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function transliterateToAscii(value: string): string {
  let output = "";
  for (const char of value) {
    output += ACCENT_MAP[char] ?? char;
  }
  return output.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

export function formatCeacText(value: string, maxLength?: number): string {
  const ascii = transliterateToAscii(collapseWhitespace(value)).toUpperCase();
  const cleaned = ascii.replace(/[^A-Z0-9 .,'-]/g, " ").replace(/\s+/g, " ").trim();
  if (typeof maxLength === "number" && maxLength > 0 && cleaned.length > maxLength) {
    return cleaned.slice(0, maxLength).trim();
  }
  return cleaned;
}

/** The DS-160 takes phone numbers as digits alone, without the extension. */
export function formatCeacPhone(value: string): string {
  return value.replace(/\s*ext\b.*$/i, "").replace(/\D/g, "");
}

const STREET_LINE = 40;
const PLACE_LENGTH = 20;
const SHORT_WORDS: Array<[RegExp, string]> = [
  [/\bCONJUNTO\b/g, "CONJ"],
  [/\bRESIDENCIAL\b/g, "RES"],
  [/\bURBANIZACION\b/g, "URB"],
  [/\bPARCELACION\b/g, "PARC"],
  [/\bAPARTAMENTO\b|\bAPARTMENT\b/g, "APT"],
  [/\bEDIFICIO\b/g, "EDIF"],
  [/\bBUILDING\b/g, "BLDG"],
  [/\bINTERIOR\b/g, "INT"],
  [/\bMANZANA\b/g, "MZ"],
  [/\bKILOMETRO\b/g, "KM"],
  [/\bCARRERA\b/g, "CRA"],
  [/\bAVENIDA\b|\bAVENUE\b/g, "AVE"],
  [/\bTRANSVERSAL\b/g, "TV"],
  [/\bDIAGONAL\b/g, "DG"],
  [/\bBARRIO\b/g, "BRR"],
  [/\bBLOQUE\b/g, "BL"],
];

/** An address in the two lines of the DS-160. Long words are shortened only when it does not fit. */
export function formatCeacStreet(value: string): { lines: string[]; cut: boolean } {
  const clean = value
    .split("#")
    .map((part) => formatCeacText(part))
    .join(" # ")
    .trim();
  const split = (text: string) => {
    const lines = [""];
    for (const word of text.split(" ")) {
      const last = lines[lines.length - 1]!;
      const next = last ? `${last} ${word}` : word;
      if (next.length <= STREET_LINE || !last) lines[lines.length - 1] = next.slice(0, STREET_LINE);
      else lines.push(word.slice(0, STREET_LINE));
    }
    return lines;
  };
  let lines = split(clean);
  if (lines.length > 2) lines = split(SHORT_WORDS.reduce((text, [long, short]) => text.replace(long, short), clean));
  return { lines: lines.slice(0, 2), cut: lines.length > 2 || clean.split(" ").some((word) => word.length > STREET_LINE) };
}

/** Cities and states have room for 20 letters. `cut` says that even the short version lost some. */
export function formatCeacPlace(value: string): { text: string; cut: boolean } {
  const text = shortPlace(value);
  return { text: text.slice(0, PLACE_LENGTH).trim(), cut: text.length > PLACE_LENGTH };
}

/** Towns whose name does not fit even without its connectors. */
const SHORT_TOWNS: Record<string, string> = {
  "SAN ANTONIO DEL TEQUENDAMA": "S ANTONIO TEQUENDAMA",
  "SAN SEBASTIAN DE MARIQUITA": "MARIQUITA",
  "SAN SEBASTIAN DE BUENAVISTA": "S SEBAST BUENAVISTA",
  "VILLA DE SAN DIEGO DE UBATE": "UBATE",
};

function shortPlace(value: string): string {
  if (value.length <= PLACE_LENGTH) return value;
  if (SHORT_TOWNS[value]) return SHORT_TOWNS[value];
  return value.replace(/ (DE LOS|DE LAS|DE LA|DEL|DE|Y|OF THE|OF) /g, " ").replace(/\bSANTA\b/g, "STA");
}

export function formatCeacDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return formatCeacText(isoDate);
  const year = match[1];
  const monthIndex = Number(match[2]) - 1;
  const day = match[3];
  const month = CEAC_MONTHS[monthIndex];
  if (!month) return formatCeacText(isoDate);
  return `${day}-${month}-${year}`;
}

export function formatCeacValue(
  value: string | number | boolean | null | undefined,
  options?: { type?: string; maxLength?: number },
): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "YES" : "NO";
  if (typeof value === "number") return String(Math.round(value));
  const raw = collapseWhitespace(String(value));
  if (!raw) return "";
  // Some people write a phone with the same dashes as a date.
  if (options?.type === "tel") return formatCeacPhone(raw);
  if (options?.type === "date" || (!options?.type && /^\d{4}-\d{2}-\d{2}$/.test(raw))) {
    return formatCeacDate(raw);
  }
  if (raw === "yes") return "YES";
  if (raw === "no") return "NO";
  if (raw === "does_not_apply" || raw === "DOES_NOT_APPLY") return "DOES NOT APPLY";
  return formatCeacText(raw, options?.maxLength);
}
