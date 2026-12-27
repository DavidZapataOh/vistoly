import { fetchWithTimeout } from "@/lib/http/timeout";

export type ResendSendResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: "provider_not_configured" | "send_failed" };

export async function sendResendEmail(input: {
  to: string;
  subject: string;
  text: string;
  fetchImpl?: typeof fetch;
}): Promise<ResendSendResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) {
    return { sent: false, reason: "provider_not_configured" };
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const override = process.env.RESEND_API_URL?.trim();
  const apiBase = (
    override && !process.env.VERCEL && !process.env.VERCEL_ENV ? override : "https://api.resend.com"
  ).replace(/\/$/, "");
  try {
    const response = await fetchWithTimeout(
      `${apiBase}/emails`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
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
