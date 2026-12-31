const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

export const MINOR_TURNED_ADULT_MESSAGE =
  "Esta persona ya cumplió 18 años. Debe entrar con su propia cuenta y aceptar sus autorizaciones de datos personales antes de pagar o generar el DS-160. El representante ya no puede autorizar por ella.";

export function bogotaIsoDate(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + BOGOTA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function ageInBogota(birthDate: string, now: Date = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const today = bogotaIsoDate(now);
  const [birthYear, birthMonth, birthDay] = birthDate.split("-").map(Number);
  const [year, month, day] = today.split("-").map(Number);
  let age = year - birthYear;
  if (month < birthMonth || (month === birthMonth && day < birthDay)) age -= 1;
  return age;
}

export function minorHasTurnedAdult(birthDate: string | undefined, now: Date = new Date()): boolean {
  if (!birthDate) return false;
  const age = ageInBogota(birthDate, now);
  return age !== null && age >= 18;
}
