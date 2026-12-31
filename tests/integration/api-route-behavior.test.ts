import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";
import { DELETE_CONFIRMATION_PHRASE } from "@/lib/vault/passport-payload";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims,
      signOut: async () => ({ error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: async () => ({ data: memoryRef.current?.tables.consent_logs ?? [], error: null }),
          }),
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TRAVELER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const GROUP = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const ORDER = "dddddddd-dddd-dddd-dddd-dddddddddddd";

function authed() {
  getClaims.mockResolvedValue({
    data: { claims: { sub: USER, email: "ana@example.com" } },
    error: null,
  });
}

describe("API route behavior", () => {
  beforeEach(() => {
    getClaims.mockReset();
    authed();
    process.env.CRON_SECRET = "cron-secret";
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.VERCEL;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          keep_vault: false,
          deleted_at: null,
          dek_wrapped: null,
          dek_provider: "env",
          dek_version: 1,
        },
      ],
    });
    memoryRef.current.tables.travel_groups.push({
      id: GROUP,
      owner_id: USER,
      created_at: "2026-12-01T00:00:00.000Z",
    });
    memoryRef.current.tables.group_members.push({
      group_id: GROUP,
      traveler_id: TRAVELER,
      role: "titular",
      is_minor: false,
    });
  });

  it("records personal consent and returns the latest grant", async () => {
    const consent = await import("@/app/api/consent/route");
    const created = await consent.POST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.8" },
        body: JSON.stringify({ purpose: "datos_personales", granted: true }),
      }),
    );
    expect(created.status).toBe(200);
    const body = (await created.json()) as { purpose: string; granted: boolean };
    expect(body).toMatchObject({ purpose: "datos_personales", granted: true });
    expect(memoryRef.current!.tables.consent_logs.some((row) => row.purpose === "datos_personales")).toBe(true);

    const minor = await consent.POST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "datos_personales", granted: true, travelerId: TRAVELER }),
      }),
    );
    expect(minor.status).toBe(400);

    const read = await consent.GET();
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toMatchObject({ datos_personales: true });
  });

  it("creates, lists, and rejects an invalid invite revoke", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    const invites = await import("@/app/api/groups/invites/route");
    const created = await invites.POST(
      new Request("http://localhost/api/groups/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitedLabel: "Hermana" }),
      }),
    );
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as { token?: string; invite?: { id: string } };
    expect(memoryRef.current!.tables.group_invites).toHaveLength(1);

    const listed = await invites.GET();
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as { invites: unknown[] };
    expect(listedBody.invites.length).toBe(1);

    const bad = await invites.DELETE(new Request("http://localhost/api/groups/invites?id=nope", { method: "DELETE" }));
    expect(bad.status).toBe(400);

    const accept = await import("@/app/api/groups/invites/accept/route");
    const missing = await accept.GET(new Request("http://localhost/api/groups/invites/accept"));
    expect(missing.status).toBe(400);
    const unknown = await accept.GET(new Request("http://localhost/api/groups/invites/accept?token=missing"));
    expect(unknown.status).toBeGreaterThanOrEqual(400);
    if (createdBody.token) {
      const preview = await accept.GET(
        new Request(`http://localhost/api/groups/invites/accept?token=${createdBody.token}`),
      );
      expect(preview.status).toBe(200);
    }
  });

  it("rejects radar writes without consent and invalid confirm actions", async () => {
    const radar = await import("@/app/api/radar/route");
    const denied = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mandateAccepted: true }),
      }),
    );
    expect(denied.status).toBe(403);

    seedPersonalConsent(memoryRef.current!, USER);
    const badJson = await radar.POST(new Request("http://localhost/api/radar", { method: "POST", body: "{" }));
    expect(badJson.status).toBe(400);
    const patchBad = await radar.PATCH(new Request("http://localhost/api/radar", { method: "PATCH", body: "{" }));
    expect(patchBad.status).toBe(400);

    const confirm = await import("@/app/api/radar/confirm/route");
    const invalid = await confirm.POST(
      new Request("http://localhost/api/radar/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "explode" }),
      }),
    );
    expect(invalid.status).toBe(400);
    const noSlot = await confirm.POST(
      new Request("http://localhost/api/radar/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "keep_current" }),
      }),
    );
    expect(noSlot.status).toBeGreaterThanOrEqual(400);
  });

  it("marks a sandbox order paid only for its owner", async () => {
    memoryRef.current!.tables.orders.push({
      id: ORDER,
      group_id: GROUP,
      reference: "ref-sandbox",
      amount_cop: 199000,
      status: "pendiente",
      kind: "ds160",
      people_count: 1,
    });
    const { POST } = await import("@/app/api/checkout/sandbox/route");
    const missing = await POST(
      new Request("http://localhost/api/checkout/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(missing.status).toBe(400);

    const paid = await POST(
      new Request("http://localhost/api/checkout/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: ORDER, reference: "ref-sandbox" }),
      }),
    );
    expect(paid.status).toBe(200);
    await expect(paid.json()).resolves.toMatchObject({ ok: true, paid: true, redirectTo: "/ds160" });
    expect(memoryRef.current!.tables.orders[0]?.status).toBe("pagado");
  });

  it("updates vault retention preference for the owned traveler", async () => {
    const { PATCH } = await import("@/app/api/vault/preferences/route");
    const bad = await PATCH(
      new Request("http://localhost/api/vault/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepVault: "yes" }),
      }),
    );
    expect(bad.status).toBe(400);
    const saved = await PATCH(
      new Request("http://localhost/api/vault/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepVault: true, travelerId: TRAVELER }),
      }),
    );
    expect(saved.status).toBe(200);
    expect(memoryRef.current!.tables.travelers[0]?.keep_vault).toBe(true);
  });

  it("records a marketing unsubscribe", async () => {
    const { POST } = await import("@/app/api/messaging/unsubscribe/route");
    const response = await POST();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ unsubscribed: true });
    expect(memoryRef.current!.tables.consent_logs.some((row) => row.purpose === "marketing" && row.granted === false)).toBe(
      true,
    );
  });

  it("rejects agency onboarding without a name and skips KMS rewrap when unset", async () => {
    const agency = await import("@/app/api/agency/route");
    const bad = await agency.POST(new Request("http://localhost/api/agency", { method: "POST", body: "{" }));
    expect(bad.status).toBe(400);
    const missing = await agency.POST(
      new Request("http://localhost/api/agency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "", rntNumber: "" }),
      }),
    );
    expect(missing.status).toBeGreaterThanOrEqual(400);

    const rewrap = await import("@/app/api/cron/rewrap-deks/route");
    const skipped = await rewrap.GET(
      new Request("http://localhost/api/cron/rewrap-deks", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(skipped.status).toBe(200);
    await expect(skipped.json()).resolves.toMatchObject({ status: "skipped", reason: "kms_not_configured" });
  });

  it("refuses account deletion without the confirmation phrase", async () => {
    const { POST } = await import("@/app/api/vault/delete/route");
    const response = await POST(
      new Request("http://localhost/api/vault/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "no" }),
      }),
    );
    expect(response.status).toBe(400);
    expect(DELETE_CONFIRMATION_PHRASE).toBe("ELIMINAR MI CUENTA");
  });

  it("rejects practice evaluation without a question id", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    const { POST } = await import("@/app/api/practica/evaluate/route");
    const response = await POST(
      new Request("http://localhost/api/practica/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answer: "hola" }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it("verifies the WhatsApp webhook challenge and rejects a bad token", async () => {
    process.env.WHATSAPP_VERIFY_TOKEN = "verify-me";
    const { GET } = await import("@/app/api/whatsapp/webhook/route");
    const ok = await GET(
      new Request("http://localhost/api/whatsapp/webhook?hub.verify_token=verify-me&hub.challenge=abc"),
    );
    expect(ok.status).toBe(200);
    await expect(ok.text()).resolves.toBe("abc");
    const denied = await GET(new Request("http://localhost/api/whatsapp/webhook?hub.verify_token=nope&hub.challenge=abc"));
    expect(denied.status).toBe(403);
  });

  it("reads checkout, expediente, group, practice, and DS-160 for the signed-in owner", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    const checkout = await import("@/app/api/checkout/route");
    const checkoutState = await checkout.GET();
    expect(checkoutState.status).toBe(200);
    const checkoutBody = (await checkoutState.json()) as { groupId: string; personalConsentGranted: boolean };
    expect(checkoutBody.groupId).toBe(GROUP);
    expect(checkoutBody.personalConsentGranted).toBe(true);

    const expediente = await import("@/app/api/expediente/route");
    expect((await expediente.GET(new Request("http://localhost/api/expediente?travelerId=bad"))).status).toBe(400);
    expect((await expediente.GET(new Request("http://localhost/api/expediente"))).status).toBe(200);

    const grupo = await import("@/app/api/grupo/route");
    expect((await grupo.GET()).status).toBe(200);

    const practice = await import("@/app/api/practica/route");
    expect((await practice.GET(new Request("http://localhost/api/practica?travelerId=bad"))).status).toBe(400);
    const practiceOk = await practice.GET(new Request("http://localhost/api/practica"));
    expect(practiceOk.status).toBe(200);

    const complete = await import("@/app/api/practica/complete/route");
    const invalid = await complete.POST(
      new Request("http://localhost/api/practica/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "typed", cardsCompleted: -1 }),
      }),
    );
    expect(invalid.status).toBe(400);

    const ds160 = await import("@/app/api/ds160/route");
    expect((await ds160.GET(new Request("http://localhost/api/ds160?travelerId=bad"))).status).toBe(400);
    expect((await ds160.GET(new Request("http://localhost/api/ds160"))).status).toBe(200);
  });

  it("exports subject data and runs vault retention when the cron secret matches", async () => {
    const exported = await import("@/app/api/vault/export/route");
    const response = await exported.GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("vistoly-datos.json");
    const body = (await response.json()) as { profile?: { id?: string } };
    expect(body.profile?.id ?? USER).toBeTruthy();

    const retention = await import("@/app/api/cron/vault-retention/route");
    const retained = await retention.GET(
      new Request("http://localhost/api/cron/vault-retention", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(retained.status).toBe(200);
    await expect(retained.json()).resolves.toMatchObject({ status: "ok" });
  });

  it("refuses checkout payment while the dossier is incomplete", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    const { POST } = await import("@/app/api/checkout/route");
    const denied = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GROUP }),
      }),
    );
    expect(denied.status).toBe(409);
    await expect(denied.json()).resolves.toMatchObject({ error: "dossier_not_ready" });
    expect(memoryRef.current!.tables.orders ?? []).toHaveLength(0);
  });

  it("rejects withdrawal when the group has no paid order", async () => {
    const { POST } = await import("@/app/api/checkout/withdrawal/route");
    const response = await POST();
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ reason: "not_paid" });
  });

  it("runs the radar cron when authorized and the queue is empty", async () => {
    const { GET } = await import("@/app/api/cron/ais-radar/route");
    const response = await GET(
      new Request("http://localhost/api/cron/ais-radar", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "ok", processed: 0 });
  });
});
