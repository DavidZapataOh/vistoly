import {
  AisParserError,
  type AisDay,
  type AisTimes,
  type AppointmentFormTokens,
  type ConfirmedAppointment,
} from "./types";

const CLOUDFLARE_MARKERS = [
  "just a moment",
  "cf-browser-verification",
  "challenge-platform",
  "cf-challenge",
  "attention required! | cloudflare",
  "checking your browser before accessing",
];

export function isCloudflareInterstitial(raw: string): boolean {
  const lowered = raw.toLowerCase();
  return CLOUDFLARE_MARKERS.some((marker) => lowered.includes(marker));
}

function assertNotBlocked(raw: string, context: string): void {
  if (isCloudflareInterstitial(raw)) {
    throw new AisParserError(`${context}: Cloudflare interstitial`);
  }
  if (
    /<html[\s>]/i.test(raw) &&
    !/"available_times"|"business_day"|csrf-token|authenticity_token|data-appointment-date|consular-appt|Consular Appointment|Cita Consular/i.test(
      raw,
    )
  ) {
    throw new AisParserError(`${context}: unexpected HTML`);
  }
}

function parseJson(raw: string, context: string): unknown {
  assertNotBlocked(raw, context);
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AisParserError(`${context}: empty body`);
  }
  if (trimmed.startsWith("<")) {
    throw new AisParserError(`${context}: unexpected HTML`);
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    throw new AisParserError(`${context}: invalid JSON`);
  }
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTime(value: unknown): value is string {
  return typeof value === "string" && /^\d{2}:\d{2}$/.test(value);
}

export function hasCsrfTokenMeta(html: string): boolean {
  const match = html.match(/<meta\s+name=["']csrf-token["']\s+content=["']([^"']+)["']/i)
    ?? html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']csrf-token["']/i);
  return Boolean(match?.[1]?.trim());
}

export function parseCsrfToken(html: string): string {
  assertNotBlocked(html, "login");
  const match = html.match(/<meta\s+name=["']csrf-token["']\s+content=["']([^"']+)["']/i)
    ?? html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']csrf-token["']/i);
  const token = match?.[1]?.trim();
  if (!token) {
    throw new AisParserError("login: csrf-token meta is missing");
  }
  return token;
}

export function parseDaysJson(raw: string, context = "days"): AisDay[] {
  const parsed = parseJson(raw, context);
  if (!Array.isArray(parsed)) {
    throw new AisParserError(`${context}: expected a JSON array`);
  }
  return parsed.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw new AisParserError(`${context}: invalid day at index ${index}`);
    }
    const row = item as Record<string, unknown>;
    if (!isIsoDate(row.date)) {
      throw new AisParserError(`${context}: invalid date at index ${index}`);
    }
    if (typeof row.business_day !== "boolean") {
      throw new AisParserError(`${context}: invalid business_day at index ${index}`);
    }
    return { date: row.date, businessDay: row.business_day };
  });
}

export function parseTimesJson(raw: string, context = "times"): AisTimes {
  const parsed = parseJson(raw, context);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AisParserError(`${context}: expected a JSON object`);
  }
  const row = parsed as Record<string, unknown>;
  if (!Array.isArray(row.available_times) || !Array.isArray(row.business_times)) {
    throw new AisParserError(`${context}: available_times and business_times are required`);
  }
  const availableTimes = row.available_times.map((value, index) => {
    if (!isTime(value)) {
      throw new AisParserError(`${context}: invalid available_times at index ${index}`);
    }
    return value;
  });
  const businessTimes = row.business_times.map((value, index) => {
    if (!isTime(value)) {
      throw new AisParserError(`${context}: invalid business_times at index ${index}`);
    }
    return value;
  });
  const business = new Set(businessTimes);
  const bookableTimes = availableTimes.filter((time) => business.has(time));
  return { availableTimes, businessTimes, bookableTimes };
}

function looksLikeSignInPage(html: string): boolean {
  return /users\/sign_in|name=["']user\[email\]["']|name=["']user\[password\]["']/i.test(html);
}

export function parseContinueActionsGroupUrl(html: string, origin: string): string {
  if (isCloudflareInterstitial(html)) {
    throw new AisParserError("continue-actions: Cloudflare interstitial");
  }
  if (!html.trim()) {
    throw new AisParserError("continue-actions: empty body");
  }
  if (looksLikeSignInPage(html)) {
    throw new AisParserError("continue-actions: AIS session expired or unauthorized");
  }
  const href =
    html.match(/<a\b[^>]*href=["']([^"']*\/groups\/[^"']+)["'][^>]*>/i)?.[1]
    ?? html.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>[^<]*\/groups\//i)?.[1]
    ?? null;
  if (!href) {
    throw new AisParserError("continue-actions: group link is missing");
  }
  let resolved: URL;
  try {
    resolved = new URL(href, origin);
  } catch {
    throw new AisParserError("continue-actions: group link is invalid");
  }
  if (resolved.origin !== new URL(origin).origin || !resolved.pathname.includes("/groups/")) {
    throw new AisParserError("continue-actions: group link is invalid");
  }
  return resolved.toString();
}

export function parseAppointmentForm(html: string): AppointmentFormTokens {
  assertNotBlocked(html, "appointment");
  const csrfToken = parseCsrfToken(html);
  const authenticity =
    html.match(/name=["']authenticity_token["']\s+value=["']([^"']+)["']/i)
    ?? html.match(/value=["']([^"']+)["']\s+name=["']authenticity_token["']/i);
  const authenticityToken = authenticity?.[1]?.trim();
  if (!authenticityToken) {
    throw new AisParserError("appointment: authenticity_token is missing");
  }
  const confirmed =
    html.match(/name=["']confirmed_limit_message["']\s+value=["']([^"']*)["']/i)?.[1] ?? null;
  const capacity =
    html.match(/name=["']appointments\[consulate_appointment\]\[use_consulate_appointment_capacity\]["']\s+value=["']([^"']*)["']/i)?.[1]
    ?? null;
  return {
    csrfToken,
    authenticityToken,
    confirmedLimitMessage: confirmed,
    useConsulateAppointmentCapacity: capacity,
  };
}

const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
  enero: "01",
  febrero: "02",
  marzo: "03",
  abril: "04",
  mayo: "05",
  junio: "06",
  julio: "07",
  agosto: "08",
  septiembre: "09",
  setiembre: "09",
  octubre: "10",
  noviembre: "11",
  diciembre: "12",
};

function extractDateFromAppointmentBlock(block: string): string | null {
  const iso = block.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso?.[1] && isIsoDate(iso[1])) return iso[1];
  const named = block.match(/\b(\d{1,2})\s+([A-Za-zÁÉÍÓÚáéíóúñÑ]+),?\s+(\d{4})\b/);
  if (!named) return null;
  const day = named[1]!.padStart(2, "0");
  const month = MONTHS[named[2]!.toLowerCase()];
  const year = named[3]!;
  if (!month) return null;
  const value = `${year}-${month}-${day}`;
  return isIsoDate(value) ? value : null;
}

export function parseConfirmedAppointment(html: string): ConfirmedAppointment {
  assertNotBlocked(html, "confirmed-appointment");
  if (looksLikeSignInPage(html) && !/consular-appt|Consular Appointment|Cita Consular|data-appointment-date/i.test(html)) {
    throw new AisParserError("confirmed-appointment: AIS session expired or unauthorized");
  }

  const dataDate = html.match(/data-appointment-date=["'](\d{4}-\d{2}-\d{2})["']/i)?.[1] ?? null;
  const consularBlock =
    html.match(/<p[^>]*class=["'][^"']*consular-appt[^"']*["'][^>]*>([\s\S]*?)<\/p>/i)?.[1]
    ?? html.match(/<(?:div|section)[^>]*class=["'][^"']*consular-appt[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/i)?.[1]
    ?? null;
  const labeled =
    html.match(/(?:Consular Appointment|Cita Consular)\s*:\s*([^<\n]+)/i)?.[1]
    ?? null;

  const date =
    (dataDate && isIsoDate(dataDate) ? dataDate : null)
    ?? (consularBlock ? extractDateFromAppointmentBlock(consularBlock) : null)
    ?? (labeled ? extractDateFromAppointmentBlock(labeled) : null);

  if (!date) {
    throw new AisParserError("confirmed-appointment: explicit confirmed date marker is missing");
  }

  const timeMatch = html.match(/data-appointment-time=["'](\d{2}:\d{2})["']/i);
  const ascDateMatch = html.match(/data-asc-date=["'](\d{4}-\d{2}-\d{2})["']/i);
  const ascTimeMatch = html.match(/data-asc-time=["'](\d{2}:\d{2})["']/i);
  return {
    date,
    time: timeMatch?.[1] ?? null,
    ascDate: ascDateMatch?.[1] ?? null,
    ascTime: ascTimeMatch?.[1] ?? null,
  };
}

export function datesInRange(days: AisDay[], minDate: string, maxDate: string): string[] {
  return days
    .filter((day) => day.businessDay && day.date >= minDate && day.date <= maxDate)
    .map((day) => day.date)
    .sort();
}
