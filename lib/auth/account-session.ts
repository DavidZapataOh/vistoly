export type AccountClaims = {
  sub?: unknown;
  is_anonymous?: unknown;
  email?: unknown;
} | null | undefined;

export function sessionEmail(claims: AccountClaims): string | null {
  return typeof claims?.email === "string" && claims.email.includes("@") ? claims.email : null;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  return `${local.slice(0, 1)}***@${domain}`;
}

export function sessionUserId(claims: AccountClaims): string | null {
  return typeof claims?.sub === "string" && claims.sub.length > 0 ? claims.sub : null;
}

export function isAnonymousSession(claims: AccountClaims): boolean {
  return claims?.is_anonymous === true;
}

export function isPermanentAccount(claims: AccountClaims): boolean {
  return sessionUserId(claims) !== null && !isAnonymousSession(claims);
}
