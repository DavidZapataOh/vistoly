/** Sends a signed-in person to where they left off. */
export const ENTER_PATH = "/entrar";

const FALLBACK_PATH = "/escaner";
const FALLBACK_ORIGIN = "https://vistoly.local";

export function sanitizeNextPath(next: string | null | undefined, origin?: string): string {
  if (!next) return FALLBACK_PATH;
  const trimmed = next.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.includes("\\")) {
    return FALLBACK_PATH;
  }

  try {
    const base = origin && origin.trim() ? origin : FALLBACK_ORIGIN;
    const target = new URL(trimmed, base);
    if (target.origin !== new URL(base).origin) return FALLBACK_PATH;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return FALLBACK_PATH;
  }
}

export function readOptionalNextPath(next: string | null | undefined, origin?: string): string | null {
  if (!next || !next.trim()) return null;
  const trimmed = next.trim();
  const sanitized = sanitizeNextPath(trimmed, origin);
  if (sanitized === FALLBACK_PATH && trimmed !== FALLBACK_PATH && !trimmed.startsWith(`${FALLBACK_PATH}?`)) {
    return null;
  }
  return sanitized;
}
