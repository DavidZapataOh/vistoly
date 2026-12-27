export const COUNTRY_CODE = "es-co" as const;
export const BOGOTA_CONSULATE_FACILITY_ID = 25 as const;
export const BOGOTA_ASC_FACILITY_ID = 26 as const;
export const AIS_ORIGIN = "https://ais.usvisa-info.com" as const;

export const RADAR_STATUSES = [
  "active",
  "paused",
  "cooldown",
  "awaiting_confirmation",
  "rescheduled",
  "revoked",
  "error",
] as const;

export const RADAR_MODES = ["alert_only", "auto_confirm"] as const;

export const RADAR_EVENT_TYPES = [
  "mandate_granted",
  "check_ok",
  "check_empty",
  "slot_found",
  "confirmation_sent",
  "confirmation_accepted",
  "confirmation_declined",
  "reschedule_verified",
  "reschedule_failed",
  "soft_ban_cooldown",
  "circuit_breaker_engaged",
  "parser_error",
  "paused",
  "revoked",
  "charge_created",
  "charge_skipped_already_paid",
] as const;

export type RadarStatus = (typeof RADAR_STATUSES)[number];
export type RadarMode = (typeof RADAR_MODES)[number];
export type RadarEventType = (typeof RADAR_EVENT_TYPES)[number];

export type RadarBudget = {
  checks_last_24h: number;
  logins_last_24h: number;
};

export type AisDay = {
  date: string;
  businessDay: boolean;
};

export type AisTimes = {
  availableTimes: string[];
  businessTimes: string[];
  bookableTimes: string[];
};

export type AppointmentFormTokens = {
  csrfToken: string;
  authenticityToken: string;
  confirmedLimitMessage: string | null;
  useConsulateAppointmentCapacity: string | null;
};

export type ConfirmedAppointment = {
  date: string;
  time: string | null;
  ascDate: string | null;
  ascTime: string | null;
};

export type RadarSlot = {
  date: string;
  time: string;
  ascDate: string | null;
  ascTime: string | null;
};

export type RadarSafeSubscription = {
  id: string;
  groupId: string;
  status: RadarStatus;
  mode: RadarMode;
  countryCode: string;
  consulateFacilityId: number;
  ascFacilityId: number;
  needsAsc: boolean;
  scheduleId: string;
  currentAppointmentDate: string;
  targetMinDate: string;
  targetMaxDate: string;
  checksLast24h: number;
  loginsLast24h: number;
  consecutiveEmptyCount: number;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  cooldownUntil: string | null;
  lastVerifiedDate: string | null;
  pendingSlotDate: string | null;
  pendingSlotTime: string | null;
  pendingAscDate: string | null;
  pendingAscTime: string | null;
  pendingExpiresAt: string | null;
  mandateConsentId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RadarTimelineEvent = {
  id: string;
  eventType: RadarEventType | string;
  payload: Record<string, unknown>;
  createdAt: string;
};

export class AisParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AisParserError";
  }
}

export class AisAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AisAuthError";
  }
}

export class AisSessionExpiredError extends AisAuthError {
  constructor(message: string) {
    super(message);
    this.name = "AisSessionExpiredError";
  }
}

export class AisRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AisRateLimitError";
  }
}

export class AisTransientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AisTransientError";
  }
}

export function isRadarStatus(value: unknown): value is RadarStatus {
  return typeof value === "string" && (RADAR_STATUSES as readonly string[]).includes(value);
}

export function isRadarMode(value: unknown): value is RadarMode {
  return typeof value === "string" && (RADAR_MODES as readonly string[]).includes(value);
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
