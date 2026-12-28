export type DekProviderId = "env" | "kms";

export interface KeyContext {
  travelerId: string;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
}

export interface WrappedDek {
  wrapped: string;
  provider: DekProviderId;
  version: number;
}

export interface KeyProvider {
  readonly id: DekProviderId;
  wrapDek(dek: Buffer, context?: KeyContext): Promise<WrappedDek>;
  unwrapDek(wrapped: string, context?: KeyContext): Promise<Buffer>;
}
