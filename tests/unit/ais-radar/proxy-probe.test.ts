import { afterEach, describe, expect, it, vi } from "vitest";
import {
  maybeRunAisProxyProbe,
  resolveProductionDeploymentId,
  sanitizeAisProxyProbeResult,
} from "@/lib/ais-radar/proxy-probe";
import {
  emptyAisProxyProbeResult,
  HttpAisTransport,
  type AisProxyProbeResult,
} from "@/lib/ais-radar/transport";

vi.mock("server-only", () => ({}));

const PROXY_URL = "http://proxy-user:proxy-secret@127.0.0.1:8080";
const LOGIN_PAGE_HTML = `<!doctype html>
<html>
  <head><meta name="csrf-token" content="csrf-live"></head>
  <body>
    <form id="sign_in_form" action="/es-co/niv/users/sign_in" method="post">
      <input name="user[email]" type="email">
    </form>
  </body>
</html>`;

type MemoryRow = {
  deployment_id: string;
  result?: AisProxyProbeResult;
};

function memoryStore(rows = new Map<string, MemoryRow>()) {
  return {
    rows,
    async claim(deploymentId: string) {
      if (rows.has(deploymentId)) return "taken" as const;
      rows.set(deploymentId, { deployment_id: deploymentId });
      return "claimed" as const;
    },
    async save(deploymentId: string, result: AisProxyProbeResult) {
      const current = rows.get(deploymentId);
      if (current) current.result = result;
    },
  };
}

const ORIGINAL_ENV = {
  VERCEL_ENV: process.env.VERCEL_ENV,
  AIS_TRANSPORT_MODE: process.env.AIS_TRANSPORT_MODE,
  AIS_PROXY_URL: process.env.AIS_PROXY_URL,
  VERCEL_DEPLOYMENT_ID: process.env.VERCEL_DEPLOYMENT_ID,
  VERCEL_URL: process.env.VERCEL_URL,
};

function restoreEnv() {
  for (const [name, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

describe("AIS proxy probe orchestration", () => {
  afterEach(() => {
    restoreEnv();
    vi.restoreAllMocks();
  });

  it("prefers VERCEL_DEPLOYMENT_ID and falls back to VERCEL_URL", () => {
    expect(
      resolveProductionDeploymentId({
        VERCEL_DEPLOYMENT_ID: "dpl_123",
        VERCEL_URL: "vistoly-abc.vercel.app",
      }),
    ).toBe("dpl_123");
    expect(resolveProductionDeploymentId({ VERCEL_URL: "vistoly-abc.vercel.app" })).toBe(
      "url:vistoly-abc.vercel.app",
    );
    expect(resolveProductionDeploymentId({})).toBeNull();
  });

  it("skips outside Vercel production or live transport", async () => {
    const store = memoryStore();
    const createTransport = vi.fn();

    await expect(
      maybeRunAisProxyProbe({
        env: { VERCEL_ENV: "preview", AIS_TRANSPORT_MODE: "live", VERCEL_DEPLOYMENT_ID: "dpl_1" },
        createStore: () => store,
        createTransport,
      }),
    ).resolves.toEqual({ ran: false, reason: "not_production" });

    await expect(
      maybeRunAisProxyProbe({
        env: { VERCEL_ENV: "production", AIS_TRANSPORT_MODE: "mock", VERCEL_DEPLOYMENT_ID: "dpl_1" },
        createStore: () => store,
        createTransport,
      }),
    ).resolves.toEqual({ ran: false, reason: "not_live" });

    expect(createTransport).not.toHaveBeenCalled();
    expect(store.rows.size).toBe(0);
  });

  it("does not send a request when the deployment id is missing or the claim fails", async () => {
    const createTransport = vi.fn();
    await expect(
      maybeRunAisProxyProbe({
        env: { VERCEL_ENV: "production", AIS_TRANSPORT_MODE: "live" },
        createStore: () => memoryStore(),
        createTransport,
      }),
    ).resolves.toEqual({ ran: false, reason: "deployment_id_missing" });

    await expect(
      maybeRunAisProxyProbe({
        env: {
          VERCEL_ENV: "production",
          AIS_TRANSPORT_MODE: "live",
          VERCEL_DEPLOYMENT_ID: "dpl_1",
        },
        createStore: () => ({
          claim: async () => "failed" as const,
          save: async () => undefined,
        }),
        createTransport,
      }),
    ).resolves.toEqual({ ran: false, reason: "claim_failed" });

    expect(createTransport).not.toHaveBeenCalled();
  });

  it("claims once per deployment and writes a sanitized result", async () => {
    const store = memoryStore();
    const log = vi.fn();
    const fetchImpl: typeof fetch = async () => new Response(LOGIN_PAGE_HTML, { status: 200 });
    const env = {
      VERCEL_ENV: "production",
      AIS_TRANSPORT_MODE: "live",
      AIS_PROXY_URL: PROXY_URL,
      VERCEL_DEPLOYMENT_ID: "dpl_live",
    };

    const first = await maybeRunAisProxyProbe({
      env,
      createStore: () => store,
      createTransport: () => new HttpAisTransport(fetchImpl, PROXY_URL),
      log,
    });
    const second = await maybeRunAisProxyProbe({
      env,
      createStore: () => store,
      createTransport: () => new HttpAisTransport(fetchImpl, PROXY_URL),
      log,
    });

    expect(first.ran).toBe(true);
    if (first.ran) {
      expect(first.result.ok).toBe(true);
      expect(JSON.stringify(first.result)).not.toContain(PROXY_URL);
      expect(JSON.stringify(first.result)).not.toContain("csrf-live");
    }
    expect(second).toEqual({ ran: false, reason: "already_claimed" });
    expect(store.rows.get("dpl_live")?.result?.ok).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("records proxy_missing without constructing a direct transport request", async () => {
    const store = memoryStore();
    const createTransport = vi.fn();
    const run = await maybeRunAisProxyProbe({
      env: {
        VERCEL_ENV: "production",
        AIS_TRANSPORT_MODE: "live",
        VERCEL_URL: "vistoly-prod.vercel.app",
      },
      createStore: () => store,
      createTransport,
      log: () => undefined,
    });

    expect(createTransport).not.toHaveBeenCalled();
    expect(run).toEqual({
      ran: true,
      result: emptyAisProxyProbeResult({
        proxyConfigured: false,
        errorCode: "proxy_missing",
      }),
    });
  });

  it("records proxy_invalid without sending a request", async () => {
    const store = memoryStore();
    const run = await maybeRunAisProxyProbe({
      env: {
        VERCEL_ENV: "production",
        AIS_TRANSPORT_MODE: "live",
        AIS_PROXY_URL: "not-a-proxy-url-with-proxy-secret",
        VERCEL_DEPLOYMENT_ID: "dpl_bad_proxy",
      },
      createStore: () => store,
      createTransport: () => {
        throw new Error("AIS proxy configuration is invalid");
      },
      log: () => undefined,
    });

    expect(run.ran).toBe(true);
    if (run.ran) {
      expect(run.result.errorCode).toBe("proxy_invalid");
      expect(JSON.stringify(run.result)).not.toContain("proxy-secret");
    }
  });

  it("strips unexpected fields from sanitized results", () => {
    const sanitized = sanitizeAisProxyProbeResult({
      ok: true,
      proxyConfigured: true,
      httpStatus: 200,
      csrfPresent: true,
      signInFormPresent: true,
      cloudflareInterstitial: false,
      latencyMs: 12.8,
      errorCode: null,
      html: "<html>secret</html>",
      cookie: "_yatri_session=abc",
    } as AisProxyProbeResult & { html: string; cookie: string });

    expect(sanitized).toEqual({
      ok: true,
      proxyConfigured: true,
      httpStatus: 200,
      csrfPresent: true,
      signInFormPresent: true,
      cloudflareInterstitial: false,
      latencyMs: 13,
      errorCode: null,
    });
  });
});
