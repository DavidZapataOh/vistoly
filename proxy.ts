import { NextRequest, NextResponse, type NextRequest as NextRequestType } from "next/server";
import { bootstrapFlags, DISTINCT_ID_COOKIE, FLAGS_COOKIE, sanitizeFlags } from "@/lib/analytics/flags";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequestType) {
  let distinctId = request.cookies.get(DISTINCT_ID_COOKIE)?.value;
  if (!distinctId) {
    distinctId = crypto.randomUUID();
  }

  const flags = sanitizeFlags(await bootstrapFlags(distinctId));
  const encodedFlags = encodeURIComponent(JSON.stringify(flags));
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-vistoly-flags", encodedFlags);
  const flaggedRequest = new NextRequest(request, { headers: requestHeaders });
  const response = await updateSession(flaggedRequest);

  const nextResponse = response instanceof NextResponse ? response : NextResponse.next({ request: flaggedRequest });
  nextResponse.cookies.set(DISTINCT_ID_COOKIE, distinctId, {
    path: "/",
    sameSite: "lax",
    httpOnly: false,
  });
  nextResponse.cookies.set(FLAGS_COOKIE, encodedFlags, {
    path: "/",
    sameSite: "lax",
    httpOnly: false,
  });
  nextResponse.headers.set("x-vistoly-flags", encodedFlags);
  return nextResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|ingest|sw\\.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
