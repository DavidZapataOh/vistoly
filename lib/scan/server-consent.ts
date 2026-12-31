export async function fetchPersonalConsentGranted(): Promise<boolean> {
  try {
    const response = await fetch("/api/consent");
    if (!response.ok) return false;
    const payload = (await response.json()) as { datos_personales?: unknown };
    return payload.datos_personales === true;
  } catch {
    return false;
  }
}

export async function redirectIfPersonalConsentRequired(
  response: Response,
  nextPath: string,
): Promise<boolean> {
  if (response.status !== 403) return false;
  const payload = (await response.clone().json().catch(() => null)) as { error?: string } | null;
  if (payload?.error !== "consent_required") return false;
  window.location.href = `/cuenta?next=${encodeURIComponent(nextPath)}`;
  return true;
}
