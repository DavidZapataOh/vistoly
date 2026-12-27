import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DekProvider } from "@/lib/db/types";
import { activeProvider, isKmsConfigured, providerFor } from "@/lib/vault/keys";
import type { KeyProvider } from "@/lib/vault/keys/provider";

type AdminClient = SupabaseClient<Database>;

export interface TravelerDekRow {
  id: string;
  dek_wrapped: string | null;
  dek_provider: DekProvider;
  dek_version: number;
}

export interface RewrapStore {
  listTravelers(): Promise<TravelerDekRow[]>;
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
}

export function createSupabaseRewrapStore(admin: AdminClient): RewrapStore {
  return {
    async listTravelers() {
      const { fetchAllPages } = await import("@/lib/db/pagination");
      try {
        return await fetchAllPages<TravelerDekRow>((from, to) =>
          admin
            .from("travelers")
            .select("id, dek_wrapped, dek_provider, dek_version")
            .is("deleted_at", null)
            .range(from, to),
        );
      } catch {
        throw new Error("Could not list traveler DEKs for rewrap");
      }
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
  },
): Promise<RewrapResult> {
  if (!options?.targetProvider && !isKmsConfigured()) {
    throw new Error("KMS is not configured");
  }

  const target = options?.targetProvider ?? activeProvider();
  const resolveProvider = options?.resolveProvider ?? providerFor;
  const travelers = await store.listTravelers();
  let rewrapped = 0;
  let skipped = 0;

  for (const traveler of travelers) {
    if (!traveler.dek_wrapped || traveler.dek_provider === target.id) {
      skipped += 1;
      continue;
    }

    const current = resolveProvider(traveler.dek_provider);
    const dek = await current.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id });
    const wrapped = await target.wrapDek(dek, { travelerId: traveler.id });
    const updated = await store.updateWrappedDek({
      id: traveler.id,
      expectedProvider: traveler.dek_provider,
      expectedWrapped: traveler.dek_wrapped,
      dek_wrapped: wrapped.wrapped,
      dek_provider: wrapped.provider,
      dek_version: traveler.dek_version + 1,
    });

    if (!updated) {
      throw new Error("Traveler DEK changed during rewrap");
    }
    rewrapped += 1;
  }

  return { examined: travelers.length, rewrapped, skipped };
}
