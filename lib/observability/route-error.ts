import { NextResponse } from "next/server";
import { captureServerException } from "@/lib/observability/sentry";
import { unconfiguredResponse } from "@/lib/vault/session";

export async function capturedRouteError(
  error: unknown,
  fallback: string,
  context: Record<string, unknown>,
): Promise<NextResponse> {
  const unconfigured = unconfiguredResponse(error);
  if (!unconfigured) {
    await captureServerException(error, context);
  }
  return unconfigured ?? NextResponse.json({ error: fallback }, { status: 500 });
}

export async function captureHandledServerError(
  error: unknown,
  context: Record<string, unknown>,
): Promise<void> {
  await captureServerException(error, context);
}
