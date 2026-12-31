import { isColombiaHoliday } from "@/lib/messaging/holidays";

const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

function bogotaParts(date: Date): { year: number; month: number; day: number; weekday: number } {
  const shifted = new Date(date.getTime() + BOGOTA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

function utcFromBogotaDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - BOGOTA_OFFSET_MS);
}

function bogotaIsoDate(date: Date): string {
  const parts = bogotaParts(date);
  const month = String(parts.month + 1).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

export function isWeekendInBogota(date: Date): boolean {
  const weekday = bogotaParts(date).weekday;
  return weekday === 0 || weekday === 6;
}

export function isNonBusinessDayInBogota(date: Date): boolean {
  return isWeekendInBogota(date) || isColombiaHoliday(bogotaIsoDate(date));
}

export function addBusinessDays(from: Date, businessDays: number): Date {
  const start = bogotaParts(from);
  let cursor = utcFromBogotaDate(start.year, start.month, start.day);
  let remaining = businessDays;
  while (remaining > 0) {
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
    if (!isNonBusinessDayInBogota(cursor)) remaining -= 1;
  }
  const end = bogotaParts(cursor);
  return utcFromBogotaDate(end.year, end.month, end.day + 1);
}

export function isWithinBusinessDays(paidAt: Date, now: Date, businessDays = 5): boolean {
  if (Number.isNaN(paidAt.getTime()) || Number.isNaN(now.getTime())) return false;
  if (now.getTime() < paidAt.getTime()) return false;
  return now.getTime() < addBusinessDays(paidAt, businessDays).getTime();
}
