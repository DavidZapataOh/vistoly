import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    // Local environments without Supabase still leave the account screen.
  }
  return NextResponse.json({ ok: true });
}
