import { saveDiagnosisToServer } from "@/lib/scan/save-diagnosis";
import { readDraft } from "@/lib/scan/storage";
import { clearDiagnosisRestorePending } from "@/lib/auth/google-sign-in";

type DraftStorage = Pick<Storage, "getItem" | "setItem">;
type FlagStorage = Pick<Storage, "removeItem">;

export async function restoreDiagnosisAfterSignIn(input: {
  draftStorage: DraftStorage | null | undefined;
  flagStorage?: FlagStorage | null;
}): Promise<"skipped" | "saved" | "consent_failed" | "upload_failed"> {
  const { draftStorage, flagStorage } = input;
  if (!draftStorage) return "skipped";

  const draft = readDraft(draftStorage);
  if (draft.personalConsent !== true) {
    clearDiagnosisRestorePending(flagStorage);
    return "skipped";
  }

  // Ley 1581: record consent for the signed-in user before writing personal data.
  const result = await saveDiagnosisToServer(draftStorage);
  if (result === "saved") {
    clearDiagnosisRestorePending(flagStorage);
  }
  return result;
}
