import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DekProvider } from "@/lib/db/types";
import { captureServerException } from "@/lib/observability/sentry";
import { activeProvider, isKmsConfigured, providerFor } from "@/lib/vault/keys";
import { KMS_REQUEST_TIMEOUT_MS } from "@/lib/vault/keys/kms-provider";
import type { KeyProvider } from "@/lib/vault/keys/provider";

type AdminClient = SupabaseClient<Database>;

export const REWRAP_BATCH_SIZE = 10;
export const REWRAP_SCAN_LIMIT = 50;
export const REWRAP_MAINTENANCE_BUDGET_MS = 20_000;
export const REWRAP_MIN_OPERATION_MS = 250;
export const REWRAP_OUTAGE_STOP_AFTER = 2;
export const REWRAP_SENTRY_INTERVAL_MS = 60 * 60 * 1000;

export interface TravelerDekRow {
  id: string;
  dek_wrapped: string | null;
  dek_provider: DekProvider;
  dek_version: number;
}

export interface RewrapStore {
  countTravelers(): Promise<number>;
  listTravelers(limit?: number, offset?: number): Promise<TravelerDekRow[]>;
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

const lastSentryReportAt = new Map<string, number>();

export function resetRewrapFailureReports(): void {
  lastSentryReportAt.clear();
}

export function createSupabaseRewrapStore(admin: AdminClient): RewrapStore {
  return {
    async countTravelers() {
      const { count, error } = await admin
        .from("travelers")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null)
        .eq("dek_provider", "env")
        .not("dek_wrapped", "is", null);
      if (error) {
        throw new Error("Could not count traveler DEKs for rewrap");
      }
      return count ?? 0;
    },
    async listTravelers(limit = REWRAP_SCAN_LIMIT, offset = 0) {
      const scanSize = Math.max(1, Math.min(limit, REWRAP_SCAN_LIMIT));
      const start = Math.max(0, offset);
      const { data, error } = await admin
        .from("travelers")
        .select("id, dek_wrapped, dek_provider, dek_version")
        .is("deleted_at", null)
        .eq("dek_provider", "env")
        .not("dek_wrapped", "is", null)
        .order("id", { ascending: true })
        .range(start, start + scanSize - 1);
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

export async function reportRewrapFailure(
  kind: "traveler" | "maintenance" | "cron",
  extra?: Record<string, unknown>,
): Promise<void> {
  const fingerprint = `kms-rewrap-${kind}`;
  const now = Date.now();
  const last = lastSentryReportAt.get(fingerprint) ?? 0;
  if (last !== 0 && now - last < REWRAP_SENTRY_INTERVAL_MS) {
    return;
  }
  lastSentryReportAt.set(fingerprint, now);
  await captureServerException(new Error(`KMS rewrap ${kind} failed`), {
    route: typeof extra?.route === "string" ? extra.route : "jobs",
    fingerprint,
    kind: "kms_rewrap",
    examined: extra?.examined,
    rewrapped: extra?.rewrapped,
    skipped: extra?.skipped,
    failed: extra?.failed,
    remaining: extra?.remaining,
  });
}

function isKmsOutage(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return /timed out|Encrypt failed|Decrypt failed|TimeoutError|KMS unavailable/i.test(message);
}

function remainingBudgetMs(deadlineMs: number): number {
  return deadlineMs - Date.now();
}

async function listScanWindow(
  store: RewrapStore,
  total: number,
  start: number,
): Promise<TravelerDekRow[]> {
  const first = await store.listTravelers(REWRAP_SCAN_LIMIT, start);
  if (start === 0 || first.length >= REWRAP_SCAN_LIMIT) {
    return first;
  }
  const wrap = await store.listTravelers(REWRAP_SCAN_LIMIT - first.length, 0);
  const seen = new Set(first.map((row) => row.id));
  return first.concat(wrap.filter((row) => !seen.has(row.id)));
}

export async function rewrapTravelerDeks(
  store: RewrapStore,
  options?: {
    resolveProvider?: (dekProvider: TravelerDekRow["dek_provider"]) => KeyProvider;
    targetProvider?: KeyProvider;
    limit?: number;
    nowMs?: number;
    deadlineMs?: number;
    route?: string;
  },
): Promise<RewrapResult> {
  if (!options?.targetProvider && !isKmsConfigured()) {
    throw new Error("KMS is not configured");
  }

  const limit = Math.max(1, Math.min(options?.limit ?? REWRAP_BATCH_SIZE, REWRAP_BATCH_SIZE));
  const target = options?.targetProvider ?? activeProvider();
  const resolveProvider = options?.resolveProvider ?? providerFor;
  const deadlineMs = options?.deadlineMs ?? Date.now() + REWRAP_MAINTENANCE_BUDGET_MS;
  const total = await store.countTravelers();
  if (total === 0) {
    return { examined: 0, rewrapped: 0, skipped: 0, failed: 0, remaining: false };
  }

  const start = (Math.floor((options?.nowMs ?? Date.now()) / 60_000) * limit) % total;
  const listed = await listScanWindow(store, total, start);
  const travelers = listed.slice(0, limit);
  let rewrapped = 0;
  let skipped = 0;
  let failed = 0;
  let consecutiveOutages = 0;
  let stoppedEarly = false;

  for (const traveler of travelers) {
    if (remainingBudgetMs(deadlineMs) < REWRAP_MIN_OPERATION_MS) {
      stoppedEarly = true;
      break;
    }
    if (!traveler.dek_wrapped || traveler.dek_provider === target.id) {
      skipped += 1;
      continue;
    }

    let dek: Buffer | null = null;
    try {
      const timeoutMs = Math.max(
        1,
        Math.min(KMS_REQUEST_TIMEOUT_MS, remainingBudgetMs(deadlineMs)),
      );
      const current = resolveProvider(traveler.dek_provider);
      dek = await current.unwrapDek(traveler.dek_wrapped, { travelerId: traveler.id, timeoutMs });
      if (remainingBudgetMs(deadlineMs) < REWRAP_MIN_OPERATION_MS) {
        stoppedEarly = true;
        break;
      }
      const wrapped = await target.wrapDek(dek, { travelerId: traveler.id, timeoutMs });
      if (remainingBudgetMs(deadlineMs) < REWRAP_MIN_OPERATION_MS) {
        stoppedEarly = true;
        break;
      }
      const roundTrip = await target.unwrapDek(wrapped.wrapped, { travelerId: traveler.id, timeoutMs });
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
        consecutiveOutages = 0;
        continue;
      }
      rewrapped += 1;
      consecutiveOutages = 0;
    } catch (error) {
      failed += 1;
      await reportRewrapFailure("traveler", {
        route: options?.route ?? "jobs",
        examined: travelers.length,
        rewrapped,
        skipped,
        failed,
        remaining: true,
      });
      if (isKmsOutage(error)) {
        consecutiveOutages += 1;
        if (consecutiveOutages >= REWRAP_OUTAGE_STOP_AFTER) {
          stoppedEarly = true;
          break;
        }
      } else {
        consecutiveOutages = 0;
      }
    } finally {
      dek?.fill(0);
    }
  }

  const examined = rewrapped + skipped + failed;
  const result: RewrapResult = {
    examined,
    rewrapped,
    skipped,
    failed,
    remaining: stoppedEarly || total > examined || failed > 0 || skipped > 0,
  };
  logRewrapResult(result);
  return result;
}
