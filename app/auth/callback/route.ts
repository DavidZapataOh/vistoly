import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  authContinuePath,
  classifyAuthCallbackError,
  cuentaErrorPath,
  isGoogleLinkFallbackCallback,
} from "@/lib/auth/callback-error";
import { sanitizeNextPath } from "@/lib/auth/next-path";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = sanitizeNextPath(url.searchParams.get("next"), url.origin);
  const callbackError = {
    error: url.searchParams.get("error"),
    errorCode: url.searchParams.get("error_code"),
    errorDescription: url.searchParams.get("error_description"),
  };

  if (isGoogleLinkFallbackCallback(callbackError)) {
    return NextResponse.redirect(new URL(authContinuePath(next, true), url.origin));
  }

  const classified = classifyAuthCallbackError(callbackError);

  if (classified) {
    return NextResponse.redirect(new URL(cuentaErrorPath(classified, next), url.origin));
  }

  if (!code) {
    return NextResponse.redirect(new URL(cuentaErrorPath("missing", next), url.origin));
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      if (isGoogleLinkFallbackCallback({ error: error.name, errorCode: error.code, errorDescription: error.message })) {
        return NextResponse.redirect(new URL(authContinuePath(next, true), url.origin));
      }
      const expired = classifyAuthCallbackError({
        error: error.name,
        errorCode: error.code,
        errorDescription: error.message,
      });
      return NextResponse.redirect(new URL(cuentaErrorPath(expired ?? "invalid", next), url.origin));
    }
  } catch {
    return NextResponse.redirect(new URL(cuentaErrorPath("invalid", next), url.origin));
  }

  return NextResponse.redirect(new URL(authContinuePath(next), url.origin));
}
