export type DekProviderId = "env" | "kms";

export interface WrappedDek {
  wrapped: string;
  provider: DekProviderId;
  version: number;
}

export interface KeyProvider {
  readonly id: DekProviderId;
  wrapDek(dek: Buffer): Promise<WrappedDek>;
  unwrapDek(wrapped: string): Promise<Buffer>;
}
