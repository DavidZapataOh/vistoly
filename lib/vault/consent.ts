import { createHash } from "node:crypto";
import type { ConsentChannel, ConsentPurpose } from "@/lib/db/types";

export const PERSONAL_DATA_TEXT_VERSION = "2026-12-18.personal.v1";
export const SENSITIVE_DATA_TEXT_VERSION = "2026-12-18.sensitive.v1";
export const MINOR_REPRESENTATION_TEXT_VERSION = "2026-12-18.minor.v1";

export const CONSENT_PURPOSES: readonly ConsentPurpose[] = [
  "datos_personales",
  "datos_sensibles",
  "marketing",
  "radar_mandato",
  "menor_representado",
];

export const CONSENT_CHANNELS: readonly ConsentChannel[] = ["web", "whatsapp", "correo"];

export interface ConsentRecordInput {
  prevHash: string | null;
  subjectId: string;
  purpose: ConsentPurpose;
  channel: ConsentChannel;
  textVersion: string;
  granted: boolean;
  ipHash: string | null;
  createdAt: string;
}

export function isConsentPurpose(value: unknown): value is ConsentPurpose {
  return typeof value === "string" && (CONSENT_PURPOSES as readonly string[]).includes(value);
}

export function isConsentChannel(value: unknown): value is ConsentChannel {
  return typeof value === "string" && (CONSENT_CHANNELS as readonly string[]).includes(value);
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  if (!trimmed) return null;
  return createHash("sha256").update(trimmed).digest("hex");
}

export function consentPayload(input: ConsentRecordInput): string {
  return [
    input.prevHash ?? "",
    input.subjectId,
    input.purpose,
    input.channel,
    input.textVersion,
    input.granted ? "true" : "false",
    input.ipHash ?? "",
    input.createdAt,
  ].join("|");
}

export function computeConsentHash(input: ConsentRecordInput): string {
  return createHash("sha256").update(consentPayload(input)).digest("hex");
}

export function personalConsentDoesNotGrantSensitive(
  purpose: ConsentPurpose,
  granted: boolean,
): boolean {
  if (purpose === "datos_personales" && granted) return true;
  return purpose !== "datos_sensibles";
}
