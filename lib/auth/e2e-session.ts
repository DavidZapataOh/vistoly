import { cookies } from "next/headers";
import type { AccountClaims } from "@/lib/auth/account-session";

export const E2E_ACCOUNT_COOKIE = "vistoly_e2e_account";
export const E2E_CONSENT_COOKIE = "vistoly_e2e_consent";

export function e2eSessionEnabled(): boolean {
  return process.env.VISTOLY_E2E_SESSION === "1" && process.env.VERCEL !== "1";
}

export async function readE2eSession(): Promise<{
  claims: NonNullable<AccountClaims>;
  consented: boolean;
} | null> {
  if (!e2eSessionEnabled()) return null;
  const store = await cookies();
  const account = store.get(E2E_ACCOUNT_COOKIE)?.value;
  if (account !== "permanent" && account !== "anonymous") return null;
  return {
    claims: {
      sub: "e2e-session-user",
      is_anonymous: account === "anonymous",
      email: account === "permanent" ? "viajero@correo.com" : undefined,
    },
    consented: store.get(E2E_CONSENT_COOKIE)?.value === "1",
  };
}
