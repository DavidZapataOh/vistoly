import { formatColombianDate } from "@/lib/messaging/whatsapp";
import { sendResendEmail } from "@/lib/messaging/resend";

export const OPS_EMAIL = "hola@vistoly.com";

function bogotaIsoDate(date: Date): string {
  const shifted = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function refundDueDate(from: Date): Date {
  return new Date(from.getTime() + 30 * 24 * 60 * 60 * 1000);
}

export async function notifyRetraction(input: {
  customerEmail: string | null;
  orderId: string;
  groupId: string;
  requestedAt: Date;
  refundDueAt: Date;
}): Promise<void> {
  const requested = formatColombianDate(bogotaIsoDate(input.requestedAt));
  const due = formatColombianDate(bogotaIsoDate(input.refundDueAt));
  const customerText = [
    `Recibimos tu solicitud de retracto el ${requested}.`,
    "El DS-160 final no se generará mientras el retracto esté en revisión.",
    `El reembolso queda pendiente y debe resolverse a más tardar el ${due}.`,
    "La tasa consular de USD 185 se paga aparte y no forma parte de este cobro.",
  ].join(" ");
  const opsText = [
    `Retraction requested for order ${input.orderId} in group ${input.groupId} on ${requested}.`,
    `Refund due by ${due}.`,
    "Bold payment links have no refund API, so the order is in revision and access stays locked.",
  ].join(" ");

  if (input.customerEmail) {
    await sendResendEmail({
      to: input.customerEmail,
      subject: "Recibimos tu solicitud de retracto",
      text: customerText,
      idempotencyKey: `retraction-customer-${input.orderId}`,
    });
  }
  await sendResendEmail({
    to: OPS_EMAIL,
    subject: "Retraction pending refund",
    text: opsText,
    idempotencyKey: `retraction-ops-${input.orderId}`,
  });
}

export async function notifyPaymentReview(input: {
  orderId: string;
  groupId: string;
  reason: string;
}): Promise<void> {
  await sendResendEmail({
    to: OPS_EMAIL,
    subject: "Payment needs review",
    text: `Order ${input.orderId} for group ${input.groupId} was moved to revision: ${input.reason}. Access stays locked.`,
    idempotencyKey: `payment-review-${input.orderId}`,
  });
}
