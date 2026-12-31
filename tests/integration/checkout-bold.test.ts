import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { completeDs160Answers } from "../helpers/complete-ds160";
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

function authed() {
  getClaims.mockResolvedValue({
    data: { claims: { sub: USER, email: "ana@example.com" } },
    error: null,
  });
}

async function readyTraveler() {
  const { GET } = await import("@/app/api/expediente/route");
  const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
    activeTravelerId: string;
  };
  const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
  await PUT(
    new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: completeDs160Answers({ surnames: "ERIKSSON", givenNames: "ANNA MARIA" }) }),
    }),
    { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
  );
  const { POST } = await import("@/app/api/expediente/[travelerId]/review/route");
  await POST(new Request("http://localhost/review", { method: "POST" }), {
    params: Promise.resolve({ travelerId: hub.activeTravelerId }),
  });
  return hub.activeTravelerId;
}

describe("checkout Bold gate", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.BOLD_WEBHOOK_SECRET;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    authed();
  });

  it("returns 403 before creating an order when personal consent is missing", async () => {
    memoryRef.current!.tables.consent_logs = [];
    const checkout = await import("@/app/api/checkout/route");
    const blocked = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160" }),
      }),
    );
    expect(blocked.status).toBe(403);
    await expect(blocked.json()).resolves.toEqual({ error: "consent_required" });
  });

  it("returns 409 before ds160_listo and creates a Bold sandbox link afterwards", async () => {
    const { GET } = await import("@/app/api/expediente/route");
    await GET(new Request("http://localhost/api/expediente"));

    const checkout = await import("@/app/api/checkout/route");
    const blocked = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160" }),
      }),
    );
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { error: string }).error).toBe("dossier_not_ready");

    await readyTraveler();
    const created = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160", amountCop: 1 }),
      }),
    );
    const payload = (await created.json()) as {
      amountCop: number;
      checkoutUrl: string;
      paymentLink: string;
    };
    expect(created.status).toBe(200);
    expect(payload.amountCop).toBe(199000);
    expect(payload.paymentLink).toMatch(/^LNK_SANDBOX_/);
    expect(payload.checkoutUrl).toContain("/checkout/sandbox");
    expect(memoryRef.current?.tables.orders).toHaveLength(1);
    expect(memoryRef.current?.tables.orders[0]?.amount_cop).toBe(199000);
  });

  it("marks a verified free second attempt as paid without creating a Bold charge", async () => {
    const travelerId = await readyTraveler();
    const memory = memoryRef.current!;
    const application = memory.tables.applications.find((row) => row.traveler_id === travelerId);
    const previousId = crypto.randomUUID();
    memory.tables.applications.push({
      id: previousId,
      traveler_id: travelerId,
      group_id: application?.group_id,
      status: "negada_214b",
      is_second_attempt: false,
      previous_application_id: null,
      created_at: "2026-01-01T00:00:00.000Z",
    });
    if (application) {
      application.is_second_attempt = true;
      application.previous_application_id = previousId;
      application.status = "ds160_listo";
    }

    const checkout = await import("@/app/api/checkout/route");
    const created = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160" }),
      }),
    );
    const payload = (await created.json()) as { skipPayment?: boolean; amountCop?: number; paid?: boolean };
    expect(created.status).toBe(200);
    expect(payload.skipPayment).toBe(true);
    expect(payload.amountCop).toBe(0);
    expect(payload.paid).toBe(true);
    expect(memory.tables.orders[0]?.status).toBe("pagado");
  });

  it("fails closed on Vercel sandbox without keys and does not invent a paid order", async () => {
    await readyTraveler();
    process.env.VERCEL_ENV = "preview";
    process.env.BOLD_ENV = "sandbox";
    delete process.env.BOLD_IDENTITY_KEY;

    const checkout = await import("@/app/api/checkout/route");
    const created = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160" }),
      }),
    );

    expect(created.status).toBe(503);
    expect(memoryRef.current?.tables.orders).toHaveLength(0);
    expect(memoryRef.current?.tables.orders.some((row) => row.status === "pagado")).toBe(false);
  });

  it("rejects checkout with 403 when Turnstile is configured and the token is missing", async () => {
    const originalSecret = process.env.TURNSTILE_SECRET_KEY;
    const originalSite = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    const originalHosts = process.env.TURNSTILE_HOSTNAMES;
    process.env.TURNSTILE_SECRET_KEY = "turnstile-secret";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "turnstile-site";
    process.env.TURNSTILE_HOSTNAMES = "localhost";
    try {
      await readyTraveler();
      const checkout = await import("@/app/api/checkout/route");
      const blocked = await checkout.POST(
        new Request("http://localhost/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "ds160" }),
        }),
      );
      expect(blocked.status).toBe(403);
      expect(((await blocked.json()) as { error: string }).error).toBe("No se pudo verificar el desafío antiabuso");
      expect(memoryRef.current?.tables.orders).toHaveLength(0);
    } finally {
      if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
      else process.env.TURNSTILE_SECRET_KEY = originalSecret;
      if (originalSite === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = originalSite;
      if (originalHosts === undefined) delete process.env.TURNSTILE_HOSTNAMES;
      else process.env.TURNSTILE_HOSTNAMES = originalHosts;
    }
  });
});
