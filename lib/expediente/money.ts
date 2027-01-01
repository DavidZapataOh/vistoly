/** Ten digits reach the highest income the dossier accepts. */
const MAX_DIGITS = 10;

/** 4000000 → "4.000.000", the way amounts are written in Colombia. */
export function formatPesos(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? String(Math.trunc(number)).replace(/\B(?=(\d{3})+$)/g, ".") : "";
}

/** What the traveler typed, without separators. A pasted amount may bring cents, which the DS-160 does not need. */
export function parsePesos(typed: string, pasted = false): number | null {
  const whole = pasted ? typed.replace(/[.,]\d{1,2}\s*$/, "") : typed;
  const digits = whole.replace(/\D/g, "").slice(0, MAX_DIGITS);
  return digits === "" ? null : Number(digits);
}

/** Where the cursor goes after the dots move: the same digits stay on its right. */
export function pesosCursor(formatted: string, digitsOnRight: number): number {
  let position = formatted.length;
  for (let left = digitsOnRight; left > 0 && position > 0; position -= 1) {
    if (/\d/.test(formatted[position - 1]!)) left -= 1;
  }
  return position > 0 && formatted[position - 1] === "." ? position - 1 : position;
}
