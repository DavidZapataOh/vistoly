import { createHmac, timingSafeEqual } from "node:crypto";

export const BOLD_API_BASE = "https://integrations.api.bold.co";
export const BOLD_PAYMENT_METHODS = ["CREDIT_CARD", "PSE", "BOTON_BANCOLOMBIA", "NEQUI"] as const;

export type BoldEnv = "sandbox" | "production";
export type BoldLinkStatus = "ACTIVE" | "PROCESSING" | "PAID" | "REJECTED" | "CANCELLED" | "EXPIRED";
export type BoldEventType = "SALE_APPROVED" | "SALE_REJECTED" | "VOID_APPROVED" | "VOID_REJECTED";

export interface BoldPaymentLinkRequest {
  amount_type: "CLOSE";
  amount: {
    currency: "COP";
    total_amount: number;
    tip_amount: 0;
  };
  reference: string;
  description: string;
  callback_url: string;
  payment_methods: Array<(typeof BOLD_PAYMENT_METHODS)[number]>;
}

export interface BoldPaymentLink {
  paymentLink: string;
  url: string;
}

export interface BoldLinkDetails {
  id: string;
  status: BoldLinkStatus;
  total: number;
  reference: string | null;
  transactionId: string | null;
  paymentMethod: string | null;
}

export interface BoldWebhookEvent {
  id: string;
  type: BoldEventType;
  subject: string | null;
  paymentId: string;
  amountTotal: number;
  currency: string;
  paymentMethod: string | null;
  reference: string | null;
}

export class BoldConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BoldConfigError";
  }
}

export function boldEnv(env = process.env.BOLD_ENV): BoldEnv {
  return env === "production" ? "production" : "sandbox";
}

export function isBoldProduction(): boolean {
  return boldEnv() === "production";
}

export function boldIdentityKey(): string | undefined {
  const key = process.env.BOLD_IDENTITY_KEY?.trim();
  return key ? key : undefined;
}

export function isVercelRuntime(): boolean {
  return Boolean(process.env.VERCEL) || Boolean(process.env.VERCEL_ENV);
}

// Missing keys must never invent a paid order. Local simulation is allowed only
// in local test/dev, never on a Vercel deployment, and never with a fallback secret.
export function isLocalSimulationEnabled(): boolean {
  if (isVercelRuntime()) return false;
  if (process.env.NODE_ENV !== "test" && process.env.BOLD_ALLOW_LOCAL_SIMULATION !== "true") {
    return false;
  }
  return !boldIdentityKey();
}

export function boldSimulationEnabled(): boolean {
  return isLocalSimulationEnabled();
}

// Local-only Bold origin for isolated reconcile tests. Ignored on Vercel so a
// deployed app cannot be pointed at a fake payment-status service.
export function localBoldApiBase(): string | null {
  if (isVercelRuntime()) return null;
  const override = process.env.BOLD_API_URL?.trim();
  return override ? override.replace(/\/$/, "") : null;
}

export function boldWebhookSecret(): string | undefined {
  const configured = process.env.BOLD_WEBHOOK_SECRET;
  if (isBoldProduction()) {
    const secret = configured?.trim();
    return secret ? secret : undefined;
  }

  // Local simulation can verify signed webhooks without calling Bold.
  // This path is disabled on Vercel and never invents a fallback secret.
  if (isLocalSimulationEnabled()) {
    const localSecret = configured?.trim();
    return localSecret ? localSecret : undefined;
  }

  // Bold sandbox webhooks are signed with an empty secret. Allow that only when
  // the identity key is present so a deployed sandbox cannot accept unsigned traffic
  // without Bold credentials. Never invent a hardcoded fallback secret.
  if (!boldIdentityKey()) return undefined;
  if (configured === undefined || configured === "") return "";
  return configured.trim();
}

export function boldConfigured(): boolean {
  if (!boldIdentityKey()) return false;
  if (isBoldProduction()) return Boolean(process.env.BOLD_WEBHOOK_SECRET?.trim());
  return true;
}

export function assertBoldRuntimeConfig(): void {
  if (isLocalSimulationEnabled()) return;
  if (!boldIdentityKey()) {
    throw new BoldConfigError("Bold is not configured");
  }
  if (isBoldProduction() && !process.env.BOLD_WEBHOOK_SECRET?.trim()) {
    throw new BoldConfigError("Bold is not configured for production");
  }
}

function httpsHostUrl(host: string): string {
  const trimmed = host.trim().replace(/\/$/, "");
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/$/, "");
  return `https://${trimmed}`;
}

export function appBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (productionHost) return httpsHostUrl(productionHost);
  const vercelHost = process.env.VERCEL_URL?.trim();
  if (vercelHost) return httpsHostUrl(vercelHost);
  return "http://localhost:3100";
}

export function copToCents(amountCop: number): number {
  if (!Number.isInteger(amountCop) || amountCop < 0) {
    throw new Error("amount_cop must be a non-negative integer");
  }
  return amountCop * 100;
}

export function centsToCop(amountInCents: number): number {
  if (!Number.isInteger(amountInCents) || amountInCents < 0 || amountInCents % 100 !== 0) {
    throw new Error("amount_in_cents must be a whole COP peso amount");
  }
  return amountInCents / 100;
}

export function saasPaymentDescription(people: number): string {
  const count = Number.isInteger(people) && people > 0 ? people : 1;
  return `Acceso plataforma SaaS en la nube Vistoly - ${count} viajero(s)`;
}

export function checkoutCallbackUrl(orderId: string, reference: string): string {
  const url = new URL("/checkout", `${appBaseUrl()}/`);
  url.searchParams.set("order", orderId);
  url.searchParams.set("ref", reference);
  return url.toString();
}

export function buildPaymentLinkPayload(input: {
  amountCop: number;
  reference: string;
  people: number;
  orderId: string;
}): BoldPaymentLinkRequest {
  if (!Number.isInteger(input.amountCop) || input.amountCop <= 0) {
    throw new Error("Bold total_amount must be a positive whole COP amount");
  }
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(input.reference)) {
    throw new Error("Bold reference must be alphanumeric, underscore, or hyphen, max 60 chars");
  }
  return {
    amount_type: "CLOSE",
    amount: {
      currency: "COP",
      total_amount: input.amountCop,
      tip_amount: 0,
    },
    reference: input.reference,
    description: saasPaymentDescription(input.people),
    callback_url: checkoutCallbackUrl(input.orderId, input.reference),
    payment_methods: [...BOLD_PAYMENT_METHODS],
  };
}

export function parsePaymentLinkResponse(body: unknown): BoldPaymentLink {
  if (!body || typeof body !== "object") {
    throw new Error("Bold payment link response is invalid");
  }
  const payload = (body as { payload?: unknown }).payload;
  if (!payload || typeof payload !== "object") {
    throw new Error("Bold payment link payload is missing");
  }
  const row = payload as Record<string, unknown>;
  if (typeof row.payment_link !== "string" || typeof row.url !== "string") {
    throw new Error("Bold payment link payload is incomplete");
  }
  return { paymentLink: row.payment_link, url: row.url };
}

export function parseLinkDetails(body: unknown): BoldLinkDetails {
  const source =
    body && typeof body === "object" && "payload" in body && (body as { payload?: unknown }).payload
      ? (body as { payload: unknown }).payload
      : body;
  if (!source || typeof source !== "object") {
    throw new Error("Bold link status response is invalid");
  }
  const row = source as Record<string, unknown>;
  const status = typeof row.status === "string" ? row.status : "";
  const allowed: BoldLinkStatus[] = ["ACTIVE", "PROCESSING", "PAID", "REJECTED", "CANCELLED", "EXPIRED"];
  if (!allowed.includes(status as BoldLinkStatus)) {
    throw new Error("Bold link status is unknown");
  }
  const total = Number(row.total);
  if (!Number.isFinite(total)) {
    throw new Error("Bold link total is invalid");
  }
  return {
    id: typeof row.id === "string" ? row.id : "",
    status: status as BoldLinkStatus,
    total,
    reference: typeof row.reference === "string" ? row.reference : null,
    transactionId: typeof row.transaction_id === "string" ? row.transaction_id : null,
    paymentMethod: typeof row.payment_method === "string" ? row.payment_method : null,
  };
}

function authHeaders(): HeadersInit {
  const key = boldIdentityKey();
  if (!key) throw new BoldConfigError("BOLD_IDENTITY_KEY is missing");
  return {
    Authorization: `x-api-key ${key}`,
    "Content-Type": "application/json",
  };
}

export async function createPaymentLink(input: {
  amountCop: number;
  reference: string;
  people: number;
  orderId: string;
}): Promise<BoldPaymentLink> {
  assertBoldRuntimeConfig();
  const payload = buildPaymentLinkPayload(input);

  if (boldSimulationEnabled()) {
    const paymentLink = `LNK_SANDBOX_${input.orderId.replace(/-/g, "").slice(0, 12)}`;
    const url = new URL("/checkout/sandbox", `${appBaseUrl()}/`);
    url.searchParams.set("order", input.orderId);
    url.searchParams.set("ref", input.reference);
    return { paymentLink, url: url.toString() };
  }

  const { fetchWithTimeout } = await import("@/lib/http/timeout");
  const response = await fetchWithTimeout(`${BOLD_API_BASE}/online/link/v1`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as unknown;
  if (!response.ok) {
    throw new Error("Bold payment link could not be created");
  }
  return parsePaymentLinkResponse(body);
}

export async function getPaymentLinkStatus(paymentLink: string): Promise<BoldLinkDetails> {
  assertBoldRuntimeConfig();
  if (boldSimulationEnabled()) {
    const localBase = localBoldApiBase();
    if (!localBase) {
      // Missing keys must never invent a paid order.
      return {
        id: paymentLink,
        status: "ACTIVE",
        total: 0,
        reference: null,
        transactionId: null,
        paymentMethod: null,
      };
    }
    const { fetchWithTimeout } = await import("@/lib/http/timeout");
    const response = await fetchWithTimeout(`${localBase}/online/link/v1/${encodeURIComponent(paymentLink)}`, {
      headers: { Accept: "application/json" },
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) {
      throw new Error("Bold payment link status could not be read");
    }
    return parseLinkDetails(body);
  }
  const { fetchWithTimeout } = await import("@/lib/http/timeout");
  const response = await fetchWithTimeout(`${BOLD_API_BASE}/online/link/v1/${encodeURIComponent(paymentLink)}`, {
    headers: authHeaders(),
  });
  const body = (await response.json()) as unknown;
  if (!response.ok) {
    throw new Error("Bold payment link status could not be read");
  }
  return parseLinkDetails(body);
}

export function encodeBoldWebhookBody(rawBody: string): string {
  return Buffer.from(rawBody, "utf8").toString("base64");
}

export function signBoldWebhook(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(encodeBoldWebhookBody(rawBody)).digest("hex");
}

export function verifyBoldSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string,
): boolean {
  if (!signatureHeader) return false;
  const expected = signBoldWebhook(rawBody, secret).toLowerCase();
  const received = signatureHeader.trim().toLowerCase();
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(received, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return timingSafeEqual(expectedBuf, receivedBuf);
}

export function parseBoldWebhookEvent(payload: unknown): BoldWebhookEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const row = payload as Record<string, unknown>;
  const type = row.type;
  if (
    type !== "SALE_APPROVED" &&
    type !== "SALE_REJECTED" &&
    type !== "VOID_APPROVED" &&
    type !== "VOID_REJECTED"
  ) {
    return null;
  }
  if (typeof row.id !== "string" || !row.data || typeof row.data !== "object") return null;
  const data = row.data as Record<string, unknown>;
  const paymentId =
    typeof data.payment_id === "string"
      ? data.payment_id
      : typeof row.subject === "string"
        ? row.subject
        : "";
  if (!paymentId) return null;
  const amount = data.amount && typeof data.amount === "object" ? (data.amount as Record<string, unknown>) : null;
  const amountTotal = Number(amount?.total);
  if (!Number.isFinite(amountTotal)) return null;
  const metadata =
    data.metadata && typeof data.metadata === "object" ? (data.metadata as Record<string, unknown>) : null;
  return {
    id: row.id,
    type,
    subject: typeof row.subject === "string" ? row.subject : null,
    paymentId,
    amountTotal,
    currency: typeof amount?.currency === "string" ? amount.currency.trim().toUpperCase() : "",
    paymentMethod: typeof data.payment_method === "string" ? data.payment_method : null,
    reference: typeof metadata?.reference === "string" ? metadata.reference : null,
  };
}
