export type AccountClaims = {
  sub?: unknown;
  is_anonymous?: unknown;
} | null | undefined;

export function sessionUserId(claims: AccountClaims): string | null {
  return typeof claims?.sub === "string" && claims.sub.length > 0 ? claims.sub : null;
}

export function isAnonymousSession(claims: AccountClaims): boolean {
  return claims?.is_anonymous === true;
}

export function isPermanentAccount(claims: AccountClaims): boolean {
  return sessionUserId(claims) !== null && !isAnonymousSession(claims);
}
