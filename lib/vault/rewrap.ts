import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DekProvider } from "@/lib/db/types";
import { activeProvider, isKmsConfigured, providerFor } from "@/lib/vault/keys";
import type { KeyProvider } from "@/lib/vault/keys/provider";

type AdminClient = SupabaseClient<Database>;

export const REWRAP_BATCH_SIZE = 10;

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
  remaining: boolean;
}

export function createSupabaseRewrapStore(admin: AdminClient): RewrapStore {
  return {
    async listTravelers(limit = REWRAP_BATCH_SIZE) {
      const batchSize = Math.max(1, Math.min(limit, REWRAP_BATCH_SIZE));
      const { data, error } = await admin
        .from("travelers")
        .select("id, dek_wrapped, dek_provider, dek_version")
        .is("deleted_at", null)
        .eq("dek_provider", "env")
        .not("dek_wrapped", "is", null)
        .order("id", { ascending: true })
        .limit(batchSize + 1);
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
        .select("id")
        .maybeSingle();
      if (error) {
        throw new Error("Could not persist a rewrapped traveler DEK");
      }
      return Boolean(data?.id);
    },
  };
}

export async function rewrapTravelerDeks(
  store: RewrapStore,
  options?: {
    resolveProvider?: (dekProvider: TravelerDekRow["dek_provider"]) => KeyProvider;
    targetProvider?: KeyProvider;
    limit?: number;
  },
): Promise<RewrapResult> {
  if (!options?.targetProvider && !isKmsConfigured()) {
    throw new Error("KMS is not configured");
  }

  const limit = Math.max(1, Math.min(options?.limit ?? REWRAP_BATCH_SIZE, REWRAP_BATCH_SIZE));
  const target = options?.targetProvider ?? activeProvider();
  const resolveProvider = options?.resolveProvider ?? providerFor;
  const listed = await store.listTravelers(limit + 1);
  const travelers = listed.slice(0, limit);
  let rewrapped = 0;
  let skipped = 0;

  for (const traveler of travelers) {
    if (!traveler.dek_wrapped || traveler.dek_provider === target.id) {
      skipped += 1;
      continue;
    }

    const current = resolveProvider(traveler.dek_provider);
    const dek = await current.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
    try {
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
        // Another writer changed the row. Leave that version in place and retry later.
        skipped += 1;
        continue;
      }
      rewrapped += 1;
    } finally {
      dek.fill(0);
    }
  }

  return {
    examined: travelers.length,
    rewrapped,
    skipped,
    remaining: listed.length > limit,
  };
}
