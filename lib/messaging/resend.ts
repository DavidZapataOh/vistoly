import { fetchWithTimeout } from "@/lib/http/timeout";

export type ResendSendResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: "provider_not_configured" | "send_failed" };

export type ResendBatchItem = {
  to: string;
  subject: string;
  text: string;
};

export type ResendBatchResult =
  | { ok: true; ids: Array<string | null> }
  | { ok: false; reason: "provider_not_configured" | "send_failed" };

function resendConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) return null;
  const override = process.env.RESEND_API_URL?.trim();
  const apiBase = (
    override && !process.env.VERCEL && !process.env.VERCEL_ENV ? override : "https://api.resend.com"
  ).replace(/\/$/, "");
  return { apiKey, from, apiBase };
}

export async function sendResendEmail(input: {
  to: string;
  subject: string;
  text: string;
  fetchImpl?: typeof fetch;
  idempotencyKey?: string;
}): Promise<ResendSendResult> {
  const config = resendConfig();
  if (!config) {
    return { sent: false, reason: "provider_not_configured" };
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchWithTimeout(
      `${config.apiBase}/emails`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: config.from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
        }),
      },
      15_000,
      fetchImpl,
    );
    if (!response.ok) return { sent: false, reason: "send_failed" };
    const payload = (await response.json()) as { id?: string };
    return { sent: true, id: payload.id ?? null };
  } catch {
    return { sent: false, reason: "send_failed" };
  }
}

export async function sendResendBatch(
  items: ResendBatchItem[],
  options: { fetchImpl?: typeof fetch; idempotencyKey?: string } = {},
): Promise<ResendBatchResult> {
  if (items.length === 0) return { ok: true, ids: [] };
  if (items.length > 100) {
    return { ok: false, reason: "send_failed" };
  }
  const config = resendConfig();
  if (!config) {
    return { ok: false, reason: "provider_not_configured" };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchWithTimeout(
      `${config.apiBase}/emails/batch`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
        },
        body: JSON.stringify(
          items.map((item) => ({
            from: config.from,
            to: [item.to],
            subject: item.subject,
            text: item.text,
          })),
        ),
      },
      20_000,
      fetchImpl,
    );
    if (!response.ok) return { ok: false, reason: "send_failed" };
    const payload = (await response.json()) as { data?: Array<{ id?: string }> };
    const ids = items.map((_, index) => payload.data?.[index]?.id ?? null);
    return { ok: true, ids };
  } catch {
    return { ok: false, reason: "send_failed" };
  }
}
