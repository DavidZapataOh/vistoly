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
  const cleaned = ascii.replace(/[^A-Z0-9 .,'\-\/]/g, " ").replace(/\s+/g, " ").trim();
  if (typeof maxLength === "number" && maxLength > 0 && cleaned.length > maxLength) {
    return cleaned.slice(0, maxLength).trim();
  }
  return cleaned;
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
  if (typeof value === "number") return String(value);
  const raw = collapseWhitespace(String(value));
  if (!raw) return "";
  if (options?.type === "date" || /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return formatCeacDate(raw);
  }
  if (raw === "yes") return "YES";
  if (raw === "no") return "NO";
  if (raw === "does_not_apply" || raw === "DOES_NOT_APPLY") return "DOES NOT APPLY";
  return formatCeacText(raw, options?.maxLength);
}
