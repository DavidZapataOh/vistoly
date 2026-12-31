"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { sanitizeNextPath } from "@/lib/auth/next-path";
import { markDiagnosisRestorePending } from "@/lib/auth/google-sign-in";
import { restoreDiagnosisAfterSignIn } from "@/lib/auth/restore-diagnosis";
import { createClient } from "@/lib/supabase/browser";

export function AuthContinue() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [message, setMessage] = useState("Estamos guardando tu progreso…");

  useEffect(() => {
    let cancelled = false;
    const nextPath = sanitizeNextPath(searchParams.get("next"), window.location.origin);
    const retryGoogle = searchParams.get("retry") === "google";

    async function finish() {
      if (retryGoogle) {
        setMessage("Abriendo Google…");
        try {
          markDiagnosisRestorePending(window.sessionStorage);
          const supabase = createClient();
          const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`;
          const { error } = await supabase.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo },
          });
          if (error) throw error;
        } catch {
          if (!cancelled) {
            router.replace(
              `/cuenta?error=google&next=${encodeURIComponent(nextPath)}`,
            );
          }
        }
        return;
      }

      const restored = await restoreDiagnosisAfterSignIn({
        draftStorage: window.localStorage,
        flagStorage: window.sessionStorage,
      });
      if (cancelled) return;
      if (restored === "consent_failed" || restored === "upload_failed") {
        router.replace(`/cuenta?next=${encodeURIComponent(nextPath)}`);
        return;
      }
      router.replace(nextPath);
    }

    void finish();
    return () => {
      cancelled = true;
    };
  }, [router, searchParams]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-papel px-5">
      <p role="status" className="max-w-[36ch] text-center text-[17px] leading-relaxed text-tinta">
        {message}
      </p>
    </main>
  );
}
