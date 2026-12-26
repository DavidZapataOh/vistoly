export const CHECKOUT_RETURN_POLL_INTERVAL_MS = 3000;
export const CHECKOUT_RETURN_POLL_WINDOW_MS = 30000;

export function shouldPollCheckoutReturn(input: {
  order: string | null | undefined;
  ref: string | null | undefined;
  paid: boolean;
}): boolean {
  return Boolean((input.order || input.ref) && !input.paid);
}

export function checkoutReturnPollAttempts(): number {
  return Math.ceil(CHECKOUT_RETURN_POLL_WINDOW_MS / CHECKOUT_RETURN_POLL_INTERVAL_MS);
}
