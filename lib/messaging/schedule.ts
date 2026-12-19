import { isColombiaHoliday } from "./holidays";

export type MessageCategory = "transactional" | "marketing";
export type MessageChannel = "email" | "whatsapp" | "sms";

export type RecentMessage = {
  category: MessageCategory;
  channel: MessageChannel;
  sentAt: string | Date;
};

export type CanContactInput = {
  now: Date;
  category: MessageCategory;
  channel: MessageChannel;
  hasMarketingConsent: boolean;
  isUnsubscribed: boolean;
  recentMessages: RecentMessage[];
};

export type CanContactResult =
  | { allowed: true }
  | { allowed: false; reason: "unsubscribed" | "no_consent" | "daily_limit" | "weekly_channel_limit" }
  | { allowed: false; reason: "outside_ley_2300_window"; nextSlot: Date };

const BOGOTA = "America/Bogota";

type BogotaParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
  isoDate: string;
};

function bogotaParts(date: Date): BogotaParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: BOGOTA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year,
    month,
    day,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: weekdayMap[parts.weekday ?? ""] ?? 0,
    isoDate: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

function bogotaLocalToUtc(year: number, month: number, day: number, hour: number, minute = 0, second = 0): Date {
  // America/Bogota is UTC-5 year-round.
  return new Date(Date.UTC(year, month - 1, day, hour + 5, minute, second));
}

function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

function windowForWeekday(weekday: number): { startHour: number; endHour: number } | null {
  if (weekday >= 1 && weekday <= 5) return { startHour: 7, endHour: 19 };
  if (weekday === 6) return { startHour: 8, endHour: 15 };
  return null;
}

export function isInsideLey2300Window(now: Date): boolean {
  const parts = bogotaParts(now);
  if (parts.weekday === 0) return false;
  if (isColombiaHoliday(parts.isoDate)) return false;
  const window = windowForWeekday(parts.weekday);
  if (!window) return false;
  const minutes = parts.hour * 60 + parts.minute;
  return minutes >= window.startHour * 60 && minutes < window.endHour * 60;
}

function startOfWindowOn(isoDate: string): Date | null {
  const [year, month, day] = isoDate.split("-").map(Number);
  const noon = bogotaLocalToUtc(year, month, day, 12);
  const parts = bogotaParts(noon);
  if (parts.weekday === 0 || isColombiaHoliday(isoDate)) return null;
  const window = windowForWeekday(parts.weekday);
  if (!window) return null;
  return bogotaLocalToUtc(year, month, day, window.startHour);
}

export function nextSendSlot(now: Date, category: MessageCategory): Date {
  void category;
  if (isInsideLey2300Window(now)) return now;

  const parts = bogotaParts(now);
  const todayStart = startOfWindowOn(parts.isoDate);
  if (todayStart && now < todayStart) return todayStart;

  for (let offset = 1; offset <= 21; offset += 1) {
    const candidate = startOfWindowOn(addCalendarDays(parts.isoDate, offset));
    if (candidate) return candidate;
  }
  return bogotaLocalToUtc(parts.year, parts.month, parts.day + 1, 7);
}

function asDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

function bogotaDateKey(date: Date): string {
  return bogotaParts(date).isoDate;
}

export function canContact(input: CanContactInput): CanContactResult {
  if (input.category === "marketing" && input.isUnsubscribed) {
    return { allowed: false, reason: "unsubscribed" };
  }
  if (input.category === "marketing" && !input.hasMarketingConsent) {
    return { allowed: false, reason: "no_consent" };
  }
  if (!isInsideLey2300Window(input.now)) {
    return {
      allowed: false,
      reason: "outside_ley_2300_window",
      nextSlot: nextSendSlot(input.now, input.category),
    };
  }

  if (input.category === "marketing") {
    const today = bogotaDateKey(input.now);
    const marketing = input.recentMessages.filter((message) => message.category === "marketing");
    const sentToday = marketing.some((message) => bogotaDateKey(asDate(message.sentAt)) === today);
    if (sentToday) return { allowed: false, reason: "daily_limit" };

    const weekAgo = input.now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const recentMarketing = marketing.filter((message) => asDate(message.sentAt).getTime() >= weekAgo);
    const otherChannel = recentMarketing.find((message) => message.channel !== input.channel);
    if (otherChannel) return { allowed: false, reason: "weekly_channel_limit" };
  }

  return { allowed: true };
}

export function fiscalYearInBogota(now: Date = new Date()): number {
  return bogotaParts(now).year;
}
