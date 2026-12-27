import { grantPersonalConsent, readDraft, writeDraft } from "@/lib/scan/storage";
import { PERSONAL_DATA_TEXT_VERSION } from "@/lib/vault/consent";
import { answersToPayload } from "@/lib/visa-engine/parse-answers";
import type { ScanAnswers } from "@/lib/visa-engine/types";

export const CONSENT_REQUIRED_COPY =
  "Marca la autorización para guardar tus respuestas y tu diagnóstico.";

type DraftStorage = Pick<Storage, "getItem" | "setItem"> | null | undefined;

export async function recordPersonalDataConsent(): Promise<boolean> {
  try {
    const response = await fetch("/api/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        purpose: "datos_personales",
        textVersion: PERSONAL_DATA_TEXT_VERSION,
        granted: true,
        channel: "web",
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function uploadScanAnswers(answers: ScanAnswers): Promise<boolean> {
  try {
    const response = await fetch("/api/scan/answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: answersToPayload(answers) }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export type SaveDiagnosisResult = "saved" | "consent_failed" | "upload_failed";

export async function saveDiagnosisToServer(storage: DraftStorage): Promise<SaveDiagnosisResult> {
  const draft = readDraft(storage);
  const recorded = await recordPersonalDataConsent();
  if (!recorded) return "consent_failed";

  // Group creation and first-party affiliate attribution run on the server
  // inside POST /api/scan/answers, which reads the HttpOnly vistoly_ref cookie.
  if (Object.keys(draft.answers).length > 0) {
    const uploaded = await uploadScanAnswers(draft.answers);
    if (!uploaded) return "upload_failed";
  }

  writeDraft(storage, grantPersonalConsent(draft));
  return "saved";
}
