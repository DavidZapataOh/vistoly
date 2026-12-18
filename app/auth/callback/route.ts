import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { classifyAuthCallbackError, cuentaErrorPath } from "@/lib/auth/callback-error";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/escaner";
  const classified = classifyAuthCallbackError({
    error: url.searchParams.get("error"),
    errorCode: url.searchParams.get("error_code"),
    errorDescription: url.searchParams.get("error_description"),
  });

  if (classified) {
    return NextResponse.redirect(new URL(cuentaErrorPath(classified), url.origin));
  }

  if (!code) {
    return NextResponse.redirect(new URL(cuentaErrorPath("missing"), url.origin));
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      const expired = classifyAuthCallbackError({
        error: error.name,
        errorCode: error.code,
        errorDescription: error.message,
      });
      return NextResponse.redirect(new URL(cuentaErrorPath(expired ?? "invalid"), url.origin));
    }
  } catch {
    return NextResponse.redirect(new URL(cuentaErrorPath("invalid"), url.origin));
  }

  const safeNext = next.startsWith("/") ? next : "/escaner";
  return NextResponse.redirect(new URL(safeNext, url.origin));
}
