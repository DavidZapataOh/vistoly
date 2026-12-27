const REDACTED = "[redacted]";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._\-+=/]+/gi;
const COOKIE_HEADER_RE = /\b(?:Cookie|Set-Cookie)\s*:\s*[^\n\r]+/gi;
const COOKIE_PAIR_RE =
  /\b(?:sb-[a-z0-9-]*auth-token|vistoly_ref|vistoly_did|_yatri_session|session|sid)=([^;\s]+)/gi;
const MRZ_TD3_RE = /P<[A-Z0-9<]{42}/g;
const MRZ_LINE_RE = /[A-Z0-9<]{44}/g;
const INVITE_PATH_RE = /\/grupo\/invitacion\/[^/?#\s]+/gi;
const CO_MOBILE_RE = /(?:\+?57[\s.-]?)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const E164_RE = /\+[1-9]\d{7,14}\b/g;
const CO_PASSPORT_RE = /\b[A-Z]{2}\d{6,7}\b/g;
const ICAO_PASSPORT_RE = /\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{8,9}\b/g;
const US_PASSPORT_RE = /\b\d{9}\b/g;
const AIS_SECRET_RE = /\b(?:ais[_-]?password|ais[_-]?email|_yatri_session)\b\s*[:=]\s*\S+/gi;

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "code",
  "email",
  "phone",
  "password",
  "key",
  "secret",
  "access_token",
  "refresh_token",
  "id_token",
]);

const SENSITIVE_KEY_RE =
  /(?:^|[._-])(email|phone|telefono|celular|passport|pasaporte|mrz|password|passwd|secret|token|authorization|cookie|dek|iv|ciphertext|ais|credential|ssn|cedula|document)(?:$|[._-])|(_enc$)|(^dek$)|(^iv$)|(^ciphertext$)/i;

type PostHogLike = {
  capture?: (event: string, properties?: Record<string, unknown>) => void;
};

type WebVitalMetric = {
  id?: string;
  name?: string;
  value?: number;
  rating?: string;
  delta?: number;
  navigationType?: string;
};

function isSensitiveKey(key: string): boolean {
  const normalized = key.trim();
  if (!normalized) return false;
  if (SENSITIVE_QUERY_KEYS.has(normalized.toLowerCase())) return true;
  return SENSITIVE_KEY_RE.test(normalized);
}

export function scrubString(input: string): string {
  if (!input) return input;
  let value = input;
  value = value.replace(INVITE_PATH_RE, "/grupo/invitacion/[redacted]");
  value = value.replace(EMAIL_RE, REDACTED);
  value = value.replace(JWT_RE, REDACTED);
  value = value.replace(BEARER_RE, "Bearer [redacted]");
  value = value.replace(COOKIE_HEADER_RE, (match) => match.split(":")[0] + ": [redacted]");
  value = value.replace(COOKIE_PAIR_RE, (match) => match.split("=")[0] + "=[redacted]");
  value = value.replace(MRZ_TD3_RE, REDACTED);
  value = value.replace(MRZ_LINE_RE, REDACTED);
  value = value.replace(AIS_SECRET_RE, (match) => match.split(/[:=]/)[0] + "=[redacted]");
  value = value.replace(E164_RE, REDACTED);
  value = value.replace(CO_MOBILE_RE, REDACTED);
  value = value.replace(CO_PASSPORT_RE, REDACTED);
  value = value.replace(ICAO_PASSPORT_RE, REDACTED);
  value = value.replace(US_PASSPORT_RE, REDACTED);
  return value;
}

export function scrubUrl(input: string): string {
  if (!input) return input;
  try {
    const absolute = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(input);
    const url = new URL(input, "https://vistoly.local");
    url.pathname = url.pathname.replace(INVITE_PATH_RE, "/grupo/invitacion/[redacted]");
    for (const key of [...url.searchParams.keys()]) {
      const current = url.searchParams.get(key) ?? "";
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        url.searchParams.set(key, REDACTED);
      } else {
        url.searchParams.set(key, scrubString(current));
      }
    }
    if (url.hash) {
      url.hash = scrubString(url.hash);
    }
    if (!absolute) {
      return url.pathname + url.search + url.hash;
    }
    return url.toString();
  } catch {
    return scrubString(input);
  }
}

export function scrubObject(input: unknown, depth = 0): unknown {
  if (input == null) return input;
  if (depth > 8) return REDACTED;
  if (typeof input === "string") {
    if (input.includes("://") || input.startsWith("/") || input.includes("?")) {
      return scrubUrl(input);
    }
    return scrubString(input);
  }
  if (typeof input === "number" || typeof input === "boolean") return input;
  if (input instanceof Error) {
    return scrubError(input);
  }
  if (Array.isArray(input)) {
    return input.map((entry) => scrubObject(entry, depth + 1));
  }
  if (typeof input === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        clean[key] = REDACTED;
        continue;
      }
      clean[key] = scrubObject(value, depth + 1);
    }
    return clean;
  }
  return REDACTED;
}

export function scrubError(
  error: unknown,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (error instanceof Error) {
    payload.name = scrubString(error.name);
    payload.message = scrubString(error.message);
    if (error.stack) payload.stack = scrubString(error.stack);
  } else if (typeof error === "string") {
    payload.message = scrubString(error);
  } else {
    payload.error = scrubObject(error);
  }
  if (extra) {
    payload.context = scrubObject(extra);
  }
  return payload;
}

function clientPostHog(): PostHogLike | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as Window & { posthog?: PostHogLike }).posthog;
  return candidate ?? null;
}

function emitServerLog(kind: string, payload: Record<string, unknown>): void {
  const line = JSON.stringify({
    source: "vistoly-observability",
    kind,
    ...payload,
  });
  if (kind === "error") {
    console.error(line);
    return;
  }
  console.info(line);
}

export function reportWebVital(metric: WebVitalMetric): void {
  const payload = scrubObject({
    id: metric.id,
    name: metric.name,
    value: metric.value,
    rating: metric.rating,
    delta: metric.delta,
    navigationType: metric.navigationType,
  }) as Record<string, unknown>;

  const posthog = clientPostHog();
  if (posthog?.capture) {
    posthog.capture("web_vital", payload);
    return;
  }
  if (typeof window === "undefined") {
    emitServerLog("web_vital", payload);
  }
}

export function reportSafeError(error: unknown, extra?: Record<string, unknown>): void {
  const payload = scrubError(error, extra);
  const posthog = clientPostHog();
  if (posthog?.capture) {
    posthog.capture("app_error", payload);
    return;
  }
  if (typeof window === "undefined") {
    emitServerLog("error", payload);
  }
}
