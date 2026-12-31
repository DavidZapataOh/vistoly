import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { HttpAisTransport, createAisTransport } from "@/lib/ais-radar/transport";
import { AisTransientError } from "@/lib/ais-radar/types";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("drain lease, scan updates, and AIS proxy gates", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    delete process.env.AIS_TRANSPORT_MODE;
    delete process.env.AIS_PROXY_URL;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  afterEach(() => {
    delete process.env.AIS_TRANSPORT_MODE;
    delete process.env.AIS_PROXY_URL;
  });

  it("returns busy when another worker holds the drain lease", async () => {
    const memory = memoryRef.current!;
    const admin = asAdminClient(memory) as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
    };
    const original = admin.rpc.bind(admin);
    admin.rpc = async (fn, args) => {
      if (fn === "try_acquire_drain_lease") return { data: false, error: null };
      return original(fn, args);
    };
    const result = await drainQueuedMessages(admin as never, new Date("2026-12-14T15:00:00.000Z"));
    expect(result).toMatchObject({ busy: true, examined: 0, sent: 0 });
  });

  it("updates an existing encrypted diagnosis on a second save", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    const { POST } = await import("@/app/api/scan/answers/route");
    const answers = {
      purpose: "tourism",
      durationDays: 12,
      companion: "solo",
      occupation: "employed",
      tenure: "2y_5y",
      funding: "self",
      ties: ["work"],
      travelHistory: "none",
      visaHistory: "first",
    };
    const first = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      }),
    );
    expect(first.status).toBe(200);
    const second = await POST(
      new Request("http://localhost/api/scan/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { ...answers, durationDays: 10 } }),
      }),
    );
    expect(second.status).toBe(200);
    expect(memoryRef.current!.tables.applications).toHaveLength(1);
  });

  it("refuses live AIS traffic without a proxy and reports a missing probe proxy", async () => {
    process.env.AIS_TRANSPORT_MODE = "live";
    expect(() => createAisTransport()).toThrow(AisTransientError);

    const transport = new HttpAisTransport(async () => new Response("nope"), undefined);
    const probe = await transport.probePublicSignInPage();
    expect(probe).toMatchObject({ ok: false, proxyConfigured: false, errorCode: "proxy_missing" });
  });
});
