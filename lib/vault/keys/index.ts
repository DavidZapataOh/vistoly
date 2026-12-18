import { createEnvKeyProvider } from "./env-provider";
import { createKmsKeyProvider } from "./kms-provider";
import type { DekProviderId, KeyProvider } from "./provider";

export type { DekProviderId, KeyContext, KeyProvider, WrappedDek } from "./provider";
export { createEnvKeyProvider } from "./env-provider";
export { createKmsKeyProvider, KmsKeyProviderError } from "./kms-provider";

export function isKmsConfigured(): boolean {
  return Boolean(process.env.KMS_KEY_ID?.trim());
}

export function providerFor(dekProvider: DekProviderId): KeyProvider {
  if (dekProvider === "kms") {
    return createKmsKeyProvider();
  }
  if (dekProvider === "env") {
    return createEnvKeyProvider();
  }
  throw new Error(`Unknown DEK provider: ${String(dekProvider)}`);
}

export function activeProvider(): KeyProvider {
  if (isKmsConfigured()) {
    return createKmsKeyProvider();
  }
  return createEnvKeyProvider();
}
