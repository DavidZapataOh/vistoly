import { createHash, timingSafeEqual } from "node:crypto";

export interface WompiEventPayload {
  event?: string;
  data?: Record<string, unknown>;
  signature?: {
    properties?: string[];
    checksum?: string;
  };
  timestamp?: number;
  sent_at?: string;
}

export function wompiApiBase(env = process.env.WOMPI_ENV): string {
  return env === "production" ? "https://production.wompi.co/v1" : "https://sandbox.wompi.co/v1";
}

export function wompiConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_WOMPI_PUBLIC_KEY &&
      process.env.WOMPI_INTEGRITY_SECRET &&
      process.env.WOMPI_EVENTS_SECRET,
  );
}

export function integritySignature(input: {
  reference: string;
  amountInCents: number;
  currency?: "COP";
  integritySecret: string;
}): string {
  const currency = input.currency ?? "COP";
  return createHash("sha256")
    .update(`${input.reference}${input.amountInCents}${currency}${input.integritySecret}`)
    .digest("hex");
}

function readPath(source: unknown, path: string): string {
  const parts = path.split(".");
  let current: unknown = source;
  for (const part of parts) {
    if (!current || typeof current !== "object") return "";
    current = (current as Record<string, unknown>)[part];
  }
  if (current === null || current === undefined) return "";
  return String(current);
}

export function eventChecksum(payload: WompiEventPayload, eventsSecret: string): string {
  const properties = payload.signature?.properties ?? [];
  const concatenated = properties.map((property) => readPath(payload.data, property)).join("");
  const timestamp = payload.timestamp ?? "";
  return createHash("sha256")
    .update(`${concatenated}${timestamp}${eventsSecret}`)
    .digest("hex");
}

export function verifyEventChecksum(
  payload: WompiEventPayload,
  eventsSecret: string,
  headerChecksum?: string | null,
): boolean {
  const expected = eventChecksum(payload, eventsSecret).toLowerCase();
  const received = (headerChecksum || payload.signature?.checksum || "").toLowerCase();
  if (!received || expected.length !== received.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export function transactionFromEvent(payload: WompiEventPayload): {
  id: string;
  status: string;
  amountInCents: number;
  reference: string;
} | null {
  const transaction = payload.data?.transaction;
  if (!transaction || typeof transaction !== "object") return null;
  const row = transaction as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.status !== "string" || typeof row.reference !== "string") {
    return null;
  }
  const amount = Number(row.amount_in_cents);
  if (!Number.isFinite(amount)) return null;
  return {
    id: row.id,
    status: row.status,
    amountInCents: amount,
    reference: row.reference,
  };
}
