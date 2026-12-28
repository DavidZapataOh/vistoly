import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DekProvider } from "@/lib/db/types";
import { activeProvider, isKmsConfigured, providerFor } from "@/lib/vault/keys";
import type { KeyProvider } from "@/lib/vault/keys/provider";

type AdminClient = SupabaseClient<Database>;

export const REWRAP_BATCH_SIZE = 10;
export const REWRAP_SCAN_LIMIT = 50;

export interface TravelerDekRow {
  id: string;
  dek_wrapped: string | null;
  dek_provider: DekProvider;
  dek_version: number;
}

export interface RewrapStore {
  listTravelers(limit?: number): Promise<TravelerDekRow[]>;
  updateWrappedDek(input: {
    id: string;
    expectedProvider: DekProvider;
    expectedWrapped: string;
    dek_wrapped: string;
    dek_provider: DekProvider;
    dek_version: number;
  }): Promise<boolean>;
}

export interface RewrapResult {
  examined: number;
  rewrapped: number;
  skipped: number;
  failed: number;
  remaining: boolean;
}

export function createSupabaseRewrapStore(admin: AdminClient): RewrapStore {
  return {
    async listTravelers(limit = REWRAP_SCAN_LIMIT) {
      const scanSize = Math.max(1, Math.min(limit, REWRAP_SCAN_LIMIT));
      const { data, error } = await admin
        .from("travelers")
        .select("id, dek_wrapped, dek_provider, dek_version")
        .is("deleted_at", null)
        .eq("dek_provider", "env")
        .not("dek_wrapped", "is", null)
        .order("id", { ascending: true })
        .limit(scanSize);
      if (error) {
        throw new Error("Could not list traveler DEKs for rewrap");
      }
      return (data ?? []) as TravelerDekRow[];
    },
    async updateWrappedDek(input) {
      const { data, error } = await admin
        .from("travelers")
        .update({
          dek_wrapped: input.dek_wrapped,
          dek_provider: input.dek_provider,
          dek_version: input.dek_version,
        })
        .eq("id", input.id)
        .eq("dek_provider", input.expectedProvider)
        .eq("dek_wrapped", input.expectedWrapped)
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();
      if (error) {
        throw new Error("Could not persist a rewrapped traveler DEK");
      }
      return Boolean(data?.id);
    },
  };
}

function rotateTravelers(travelers: TravelerDekRow[], nowMs: number): TravelerDekRow[] {
  if (travelers.length <= 1) return travelers;
  const offset = Math.floor(nowMs / 60_000) % travelers.length;
  return travelers.slice(offset).concat(travelers.slice(0, offset));
}

export function logRewrapResult(result: RewrapResult | { status: "failed" }): void {
  if ("examined" in result && result.examined === 0 && result.failed === 0) {
    return;
  }
  const status =
    "status" in result
      ? result.status
      : result.failed > 0 && result.rewrapped === 0
        ? "failed"
        : result.failed > 0
          ? "partial"
          : "ok";
  const payload =
    "examined" in result
      ? {
          source: "vistoly-observability",
          kind: "kms_rewrap",
          status,
          examined: result.examined,
          rewrapped: result.rewrapped,
          skipped: result.skipped,
          failed: result.failed,
          remaining: result.remaining,
        }
      : {
          source: "vistoly-observability",
          kind: "kms_rewrap",
          status: "failed",
          examined: 0,
          rewrapped: 0,
          skipped: 0,
          failed: 0,
          remaining: true,
        };
  const line = JSON.stringify(payload);
  if (status === "ok") console.info(line);
  else console.error(line);
}

export async function rewrapTravelerDeks(
  store: RewrapStore,
  options?: {
    resolveProvider?: (dekProvider: TravelerDekRow["dek_provider"]) => KeyProvider;
    targetProvider?: KeyProvider;
    limit?: number;
    nowMs?: number;
  },
): Promise<RewrapResult> {
  if (!options?.targetProvider && !isKmsConfigured()) {
    throw new Error("KMS is not configured");
  }

  const limit = Math.max(1, Math.min(options?.limit ?? REWRAP_BATCH_SIZE, REWRAP_BATCH_SIZE));
  const target = options?.targetProvider ?? activeProvider();
  const resolveProvider = options?.resolveProvider ?? providerFor;
  const listed = await store.listTravelers(REWRAP_SCAN_LIMIT);
  const rotated = rotateTravelers(listed, options?.nowMs ?? Date.now());
  const travelers = rotated.slice(0, limit);
  let rewrapped = 0;
  let skipped = 0;
  let failed = 0;

  for (const traveler of travelers) {
    if (!traveler.dek_wrapped || traveler.dek_provider === target.id) {
      skipped += 1;
      continue;
    }

    let dek: Buffer | null = null;
    try {
      const current = resolveProvider(traveler.dek_provider);
      dek = await current.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
      const wrapped = await target.wrapDek(dek, { travelerId: traveler.id });
      const roundTrip = await target.unwrapDek(wrapped.wrapped, { travelerId: traveler.id });
      const intact = roundTrip.length === dek.length && roundTrip.equals(dek);
      roundTrip.fill(0);
      if (!intact) {
        throw new Error("Rewrapped traveler DEK failed the round-trip check");
      }

      const updated = await store.updateWrappedDek({
        id: traveler.id,
        expectedProvider: traveler.dek_provider,
        expectedWrapped: traveler.dek_wrapped,
        dek_wrapped: wrapped.wrapped,
        dek_provider: wrapped.provider,
        dek_version: traveler.dek_version + 1,
      });

      if (!updated) {
        skipped += 1;
        continue;
      }
      rewrapped += 1;
    } catch {
      failed += 1;
    } finally {
      dek?.fill(0);
    }
  }

  const result: RewrapResult = {
    examined: travelers.length,
    rewrapped,
    skipped,
    failed,
    remaining: listed.length > travelers.length || failed > 0 || skipped > 0,
  };
  logRewrapResult(result);
  return result;
}
