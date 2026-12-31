"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="mt-6 inline-flex min-h-[48px] items-center text-[15px] font-medium text-petroleo underline underline-offset-4"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void fetch("/api/auth/sign-out", { method: "POST" }).finally(() => {
          router.push("/cuenta");
          router.refresh();
        });
      }}
    >
      {busy ? "Cerrando sesión…" : "Cerrar sesión"}
    </button>
  );
}
