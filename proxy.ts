import { NextResponse, type NextRequest } from "next/server";
import { bootstrapFlags, DISTINCT_ID_COOKIE, FLAGS_COOKIE } from "@/lib/analytics/flags";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const response = await updateSession(request);

  let distinctId = request.cookies.get(DISTINCT_ID_COOKIE)?.value;
  if (!distinctId) {
    distinctId = crypto.randomUUID();
  }

  const flags = await bootstrapFlags(distinctId);
  const encodedFlags = encodeURIComponent(JSON.stringify(flags));

  const nextResponse = response instanceof NextResponse ? response : NextResponse.next({ request });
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
    "/((?!_next/static|_next/image|favicon.ico|ingest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
