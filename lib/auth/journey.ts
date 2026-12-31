import { isPermanentAccount, type AccountClaims } from "@/lib/auth/account-session";
import { sanitizeNextPath } from "@/lib/auth/next-path";

export function continuesPaidJourney(nextPath: string): boolean {
  return (
    nextPath === "/expediente" ||
    nextPath.startsWith("/expediente/") ||
    nextPath === "/grupo" ||
    nextPath.startsWith("/grupo/") ||
    nextPath === "/pasaporte" ||
    nextPath.startsWith("/pasaporte?") ||
    nextPath === "/ds160" ||
    nextPath.startsWith("/ds160?") ||
    nextPath === "/practica" ||
    nextPath.startsWith("/practica?") ||
    nextPath === "/checkout" ||
    nextPath.startsWith("/checkout?") ||
    nextPath === "/radar" ||
    nextPath.startsWith("/radar?")
  );
}

export function cuentaPathForJourney(nextPath: string): string {
  return `/cuenta?next=${encodeURIComponent(sanitizeNextPath(nextPath))}`;
}

export function canEnterPaidJourney(input: {
  claims: AccountClaims;
  consented: boolean;
  nextPath: string;
}): boolean {
  return (
    isPermanentAccount(input.claims) &&
    input.consented &&
    continuesPaidJourney(sanitizeNextPath(input.nextPath))
  );
}
