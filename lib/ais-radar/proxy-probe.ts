import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  emptyAisProxyProbeResult,
  HttpAisTransport,
  type AisProxyProbeResult,
} from "./transport";

type AdminClient = SupabaseClient<Database>;

export const AIS_PROXY_PROBE_LOG_PREFIX = "[ais-proxy-probe]";

export type AisProxyProbeSkipReason =
  | "not_production"
  | "not_live"
  | "deployment_id_missing"
  | "already_claimed"
  | "claim_failed";

export type AisProxyProbeRun =
  | { ran: false; reason: AisProxyProbeSkipReason }
  | { ran: true; result: AisProxyProbeResult };

type ProbeStore = {
  claim(deploymentId: string): Promise<"claimed" | "taken" | "failed">;
  save(deploymentId: string, result: AisProxyProbeResult): Promise<void>;
};

export type AisProxyProbeEnv = {
  readonly [key: string]: string | undefined;
};

type ProbeDeps = {
  env?: AisProxyProbeEnv;
  createTransport?: () => HttpAisTransport;
  createStore?: () => ProbeStore;
  log?: (result: AisProxyProbeResult) => void;
};

function readEnv(env: AisProxyProbeEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

export function isAisProxyProbeEnabled(env: AisProxyProbeEnv = process.env): boolean {
  return env.VERCEL_ENV === "production" && env.AIS_TRANSPORT_MODE === "live";
}

/**
 * Prefer VERCEL_DEPLOYMENT_ID when system environment variables are exposed.
 * VERCEL_URL is unique per deployment and is the fallback when the deployment
 * ID is unavailable. VERCEL_PROJECT_PRODUCTION_URL is not unique per deploy.
 */
export function resolveProductionDeploymentId(
  env: AisProxyProbeEnv = process.env,
): string | null {
  const deploymentId = readEnv(env, "VERCEL_DEPLOYMENT_ID");
  if (deploymentId) return deploymentId;
  const vercelUrl = readEnv(env, "VERCEL_URL");
  if (vercelUrl) return `url:${vercelUrl}`;
  return null;
}

export function sanitizeAisProxyProbeResult(result: AisProxyProbeResult): AisProxyProbeResult {
  return {
    ok: Boolean(result.ok),
    proxyConfigured: Boolean(result.proxyConfigured),
    httpStatus: typeof result.httpStatus === "number" ? result.httpStatus : null,
    csrfPresent: Boolean(result.csrfPresent),
    signInFormPresent: Boolean(result.signInFormPresent),
    cloudflareInterstitial: Boolean(result.cloudflareInterstitial),
    latencyMs: Number.isFinite(result.latencyMs) ? Math.max(0, Math.round(result.latencyMs)) : 0,
    errorCode: result.errorCode,
  };
}

function logProbeResult(result: AisProxyProbeResult): void {
  console.info(AIS_PROXY_PROBE_LOG_PREFIX, JSON.stringify(sanitizeAisProxyProbeResult(result)));
}

function createSupabaseProbeStore(admin: AdminClient): ProbeStore {
  return {
    async claim(deploymentId) {
      const { error } = await admin.from("ais_proxy_probes").insert({ deployment_id: deploymentId });
      if (!error) return "claimed";
      if (error.code === "23505") return "taken";
      return "failed";
    },
    async save(deploymentId, result) {
      const sanitized = sanitizeAisProxyProbeResult(result);
      await admin
        .from("ais_proxy_probes")
        .update({
          completed_at: new Date().toISOString(),
          ok: sanitized.ok,
          proxy_configured: sanitized.proxyConfigured,
          http_status: sanitized.httpStatus,
          csrf_present: sanitized.csrfPresent,
          sign_in_form_present: sanitized.signInFormPresent,
          cloudflare_interstitial: sanitized.cloudflareInterstitial,
          latency_ms: sanitized.latencyMs,
          error_code: sanitized.errorCode,
        })
        .eq("deployment_id", deploymentId);
    },
  };
}

async function runClaimedProbe(
  env: AisProxyProbeEnv,
  createTransport: () => HttpAisTransport,
): Promise<AisProxyProbeResult> {
  const proxyUrl = env.AIS_PROXY_URL?.trim();
  if (!proxyUrl) {
    return emptyAisProxyProbeResult({
      proxyConfigured: false,
      errorCode: "proxy_missing",
    });
  }

  try {
    const transport = createTransport();
    return sanitizeAisProxyProbeResult(await transport.probePublicSignInPage());
  } catch {
    return emptyAisProxyProbeResult({
      proxyConfigured: false,
      errorCode: "proxy_invalid",
    });
  }
}

export async function maybeRunAisProxyProbe(deps: ProbeDeps = {}): Promise<AisProxyProbeRun> {
  const env = deps.env ?? process.env;
  if (env.VERCEL_ENV !== "production") {
    return { ran: false, reason: "not_production" };
  }
  if (env.AIS_TRANSPORT_MODE !== "live") {
    return { ran: false, reason: "not_live" };
  }

  const deploymentId = resolveProductionDeploymentId(env);
  if (!deploymentId) {
    return { ran: false, reason: "deployment_id_missing" };
  }

  let store: ProbeStore;
  try {
    store = deps.createStore?.() ?? createSupabaseProbeStore(createAdminClient());
  } catch {
    return { ran: false, reason: "claim_failed" };
  }

  let claim: "claimed" | "taken" | "failed";
  try {
    claim = await store.claim(deploymentId);
  } catch {
    return { ran: false, reason: "claim_failed" };
  }
  if (claim === "taken") return { ran: false, reason: "already_claimed" };
  if (claim !== "claimed") return { ran: false, reason: "claim_failed" };

  const result = await runClaimedProbe(env, deps.createTransport ?? (() => new HttpAisTransport()));
  try {
    await store.save(deploymentId, result);
  } catch {
    // Persistence failures must not hide the sanitized runtime log.
  }
  (deps.log ?? logProbeResult)(result);
  return { ran: true, result };
}
