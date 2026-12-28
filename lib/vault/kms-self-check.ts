import { timingSafeEqual } from "node:crypto";
import { generateDek } from "@/lib/vault/crypto";
import { createKmsKeyProvider } from "@/lib/vault/keys";
import type { KeyProvider } from "@/lib/vault/keys/provider";

export const KMS_SELF_CHECK_CONTEXT = { travelerId: "vistoly-kms-self-check" };

export async function verifyKmsRoundTrip(
  provider: KeyProvider = createKmsKeyProvider(),
): Promise<{ ok: true } | { ok: false }> {
  const dek = generateDek();
  try {
    const wrapped = await provider.wrapDek(dek, KMS_SELF_CHECK_CONTEXT);
    const roundTrip = await provider.unwrapDek(wrapped.wrapped, KMS_SELF_CHECK_CONTEXT);
    const ok = roundTrip.length === dek.length && timingSafeEqual(roundTrip, dek);
    roundTrip.fill(0);
    return ok ? { ok: true } : { ok: false };
  } catch {
    return { ok: false };
  } finally {
    dek.fill(0);
  }
}
