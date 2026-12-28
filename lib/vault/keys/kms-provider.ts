import { DecryptCommand, EncryptCommand, KMSClient } from "@aws-sdk/client-kms";
import type { KeyContext, KeyProvider, WrappedDek } from "./provider";

const DEK_VERSION = 1;

export const KMS_REQUEST_TIMEOUT_MS = 5_000;
export const KMS_CONNECTION_TIMEOUT_MS = 3_000;

export interface KmsSendOptions {
  abortSignal?: AbortSignal;
}

export interface KmsClientLike {
  send(
    command: EncryptCommand | DecryptCommand,
    options?: KmsSendOptions,
  ): Promise<{
    CiphertextBlob?: Uint8Array;
    Plaintext?: Uint8Array;
  }>;
}

export class KmsKeyProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KmsKeyProviderError";
  }
}

function requireTravelerId(context: KeyContext | undefined): string {
  const travelerId = context?.travelerId?.trim();
  if (!travelerId) {
    throw new KmsKeyProviderError("KMS key operations require traveler_id");
  }
  return travelerId;
}

function requireKeyId(keyId: string | undefined): string {
  const value = keyId?.trim();
  if (!value) {
    throw new KmsKeyProviderError("KMS_KEY_ID is not configured");
  }
  return value;
}

function defaultClient(): KmsClientLike {
  return new KMSClient({
    region: process.env.AWS_REGION,
    maxAttempts: 2,
    requestHandler: {
      requestTimeout: KMS_REQUEST_TIMEOUT_MS,
      connectionTimeout: KMS_CONNECTION_TIMEOUT_MS,
      throwOnRequestTimeout: true,
    },
  });
}

async function sendWithAbort(
  client: KmsClientLike,
  command: EncryptCommand | DecryptCommand,
  timeoutMs: number,
  abortSignal?: AbortSignal,
): Promise<{ CiphertextBlob?: Uint8Array; Plaintext?: Uint8Array }> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (abortSignal) {
    if (abortSignal.aborted) controller.abort();
    else abortSignal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await client.send(command, { abortSignal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new KmsKeyProviderError("KMS request timed out");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    abortSignal?.removeEventListener("abort", onAbort);
  }
}

export function createKmsKeyProvider(options?: {
  keyId?: string;
  client?: KmsClientLike;
  timeoutMs?: number;
}): KeyProvider {
  const keyId = requireKeyId(options?.keyId ?? process.env.KMS_KEY_ID);
  const client = options?.client ?? defaultClient();
  const defaultTimeoutMs = Math.max(1, options?.timeoutMs ?? KMS_REQUEST_TIMEOUT_MS);

  return {
    id: "kms",
    async wrapDek(dek: Buffer, context?: KeyContext): Promise<WrappedDek> {
      if (dek.length !== 32) {
        throw new KmsKeyProviderError("DEK must be 32 bytes");
      }
      const travelerId = requireTravelerId(context);
      const timeoutMs = Math.max(1, Math.min(defaultTimeoutMs, context?.timeoutMs ?? defaultTimeoutMs));
      try {
        const result = await sendWithAbort(
          client,
          new EncryptCommand({
            KeyId: keyId,
            Plaintext: dek,
            EncryptionContext: { traveler_id: travelerId },
          }),
          timeoutMs,
          context?.abortSignal,
        );
        if (!result.CiphertextBlob || result.CiphertextBlob.length === 0) {
          throw new KmsKeyProviderError("KMS Encrypt returned no ciphertext");
        }
        return {
          wrapped: Buffer.from(result.CiphertextBlob).toString("base64"),
          provider: "kms",
          version: DEK_VERSION,
        };
      } catch (error) {
        if (error instanceof KmsKeyProviderError) throw error;
        throw new KmsKeyProviderError("KMS Encrypt failed");
      }
    },
    async unwrapDek(wrapped: string, context?: KeyContext): Promise<Buffer> {
      const travelerId = requireTravelerId(context);
      const timeoutMs = Math.max(1, Math.min(defaultTimeoutMs, context?.timeoutMs ?? defaultTimeoutMs));
      try {
        const result = await sendWithAbort(
          client,
          new DecryptCommand({
            KeyId: keyId,
            CiphertextBlob: Buffer.from(wrapped, "base64"),
            EncryptionContext: { traveler_id: travelerId },
          }),
          timeoutMs,
          context?.abortSignal,
        );
        if (!result.Plaintext || result.Plaintext.length === 0) {
          throw new KmsKeyProviderError("KMS Decrypt returned no plaintext");
        }
        const dek = Buffer.from(result.Plaintext);
        if (dek.length !== 32) {
          throw new KmsKeyProviderError("KMS Decrypt returned an invalid DEK");
        }
        return dek;
      } catch (error) {
        if (error instanceof KmsKeyProviderError) throw error;
        throw new KmsKeyProviderError("KMS Decrypt failed");
      }
    },
  };
}
