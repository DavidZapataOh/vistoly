import type { RadarBudget } from "./types";

const BOGOTA = "America/Bogota";
const CHECKS_PER_24H = 70;
const LOGINS_PER_24H = 2;
const EMPTY_STREAK_LIMIT = 3;
const EMPTY_COOLDOWN_MINUTES = 60;
const MIN_INTERVAL_MINUTES = 12;
const MAX_INTERVAL_MINUTES = 20;
const FLEET_COOLDOWN_RATIO = 0.2;

function bogotaHourMinute(now: Date): { hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: BOGOTA,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, part.value]));
  return { hour: Number(parts.hour), minute: Number(parts.minute) };
}

export function isWithinPollingWindow(now: Date): boolean {
  const { hour, minute } = bogotaHourMinute(now);
  const minutes = hour * 60 + minute;
  return minutes >= 5 * 60 && minutes < 23 * 60;
}

export function computeNextCheckAt(
  now: Date,
  fleetDegraded: boolean,
  rng: () => number = Math.random,
): Date {
  const sample = rng();
  const unit = Number.isFinite(sample) ? Math.min(1, Math.max(0, sample)) : 0;
  const jittered = MIN_INTERVAL_MINUTES + unit * (MAX_INTERVAL_MINUTES - MIN_INTERVAL_MINUTES);
  const minutes = fleetDegraded ? jittered * 2 : jittered;
  return new Date(now.getTime() + minutes * 60_000);
}

export function checkBudget(sub: RadarBudget): boolean {
  return sub.checks_last_24h < CHECKS_PER_24H && sub.logins_last_24h < LOGINS_PER_24H;
}

export function evaluateEmptyStreak(consecutiveEmpty: number): {
  cooldown: boolean;
  minutes: number;
} {
  if (consecutiveEmpty >= EMPTY_STREAK_LIMIT) {
    return { cooldown: true, minutes: EMPTY_COOLDOWN_MINUTES };
  }
  return { cooldown: false, minutes: 0 };
}

export function isFleetCircuitBreakerOpen(activeCount: number, cooldownCount: number): boolean {
  if (activeCount <= 0) return false;
  const total = activeCount + cooldownCount;
  if (total <= 0) return false;
  return cooldownCount / total > FLEET_COOLDOWN_RATIO;
}

export function shouldResetDailyCounters(lastCheckedAt: string | null, now: Date): boolean {
  if (!lastCheckedAt) return false;
  return now.getTime() - new Date(lastCheckedAt).getTime() >= 24 * 60 * 60 * 1000;
}

export function transientBackoffMinutes(consecutiveFailures: number): number {
  const exponent = Math.max(0, Math.min(5, consecutiveFailures));
  return Math.min(120, 5 * 2 ** exponent);
}

export function nextPollingWindowStart(now: Date): Date {
  const { hour, minute } = bogotaHourMinute(now);
  const minutes = hour * 60 + minute;
  const windowStart = 5 * 60;
  if (minutes < windowStart) {
    return new Date(now.getTime() + (windowStart - minutes) * 60_000);
  }
  const minutesUntilNext = 24 * 60 - minutes + windowStart;
  return new Date(now.getTime() + minutesUntilNext * 60_000);
}
