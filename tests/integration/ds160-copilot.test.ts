import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptJson } from "@/lib/expediente/crypto-answers";
import { unwrapTravelerDek, type TravelerRecord } from "@/lib/vault/travelers";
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

async function markPaid(travelerId: string) {
  const memory = memoryRef.current!;
  const application = memory.tables.applications.find((row) => row.traveler_id === travelerId);
  if (application) application.status = "pagado";
  const groupId = String(application?.group_id ?? memory.tables.travel_groups[0]?.id ?? "");
  memory.tables.orders.push({
    id: crypto.randomUUID(),
    group_id: groupId,
    kind: "ds160",
    amount_cop: 199000,
    people_count: 1,
    reference: `vis_test_${Date.now()}`,
    status: "pagado",
    created_at: new Date().toISOString(),
  });
}

describe("DS-160 copilot APIs", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  it("returns 401 before parsing a malformed CEAC metadata body", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { PUT } = await import("@/app/api/ds160/[travelerId]/ceac-meta/route");
    const response = await PUT(
      new Request("http://localhost/api/ds160/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/ceac-meta", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
      { params: Promise.resolve({ travelerId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }) },
    );
    expect(response.status).toBe(401);
  });

  it("stays locked before payment and unlocks after a paid order", async () => {
    authed();
    const travelerId = await readyTraveler();
    const { GET } = await import("@/app/api/ds160/route");

    const locked = await GET(new Request(`http://localhost/api/ds160?travelerId=${travelerId}`));
    expect(locked.status).toBe(200);
    const lockedBody = (await locked.json()) as { unlocked: boolean; reason?: string; pages?: unknown };
    expect(lockedBody.unlocked).toBe(false);
    expect(lockedBody.reason).toBe("payment_required");
    expect(lockedBody.pages).toBeUndefined();
    expect(JSON.stringify(lockedBody)).not.toMatch(/"pages"|ceacMeta|valueEn|Surnames/);

    await markPaid(travelerId);
    const unlocked = await GET(new Request(`http://localhost/api/ds160?travelerId=${travelerId}`));
    const unlockedBody = (await unlocked.json()) as {
      unlocked: boolean;
      pages: Array<{ id: string; fields: Array<{ id: string; valueEn: string }> }>;
    };
    expect(unlockedBody.unlocked).toBe(true);
    expect(unlockedBody.pages[0]?.fields.find((field) => field.id === "surnames")?.valueEn).toBe("ERIKSSON");
    const preparer = unlockedBody.pages
      .find((page) => page.id === "sign-submit")
      ?.fields.find((field) => field.id === "preparerAssisted");
    expect(preparer?.valueEn).toBe("YES");
  });

  it("encrypts CEAC metadata and never stores the Application ID in plaintext", async () => {
    authed();
    const travelerId = await readyTraveler();
    await markPaid(travelerId);

    const { PUT } = await import("@/app/api/ds160/[travelerId]/ceac-meta/route");
    const saved = await PUT(
      new Request(`http://localhost/api/ds160/${travelerId}/ceac-meta`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: "AA00BBBB12",
          securityQuestion: "CITY",
          securityAnswer: "BOGOTA",
        }),
      }),
      { params: Promise.resolve({ travelerId }) },
    );
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as { applicationIdMasked: string };
    expect(savedBody.applicationIdMasked.endsWith("BB12")).toBe(true);

    const memory = memoryRef.current!;
    const application = memory.tables.applications.find((row) => row.traveler_id === travelerId);
    expect(String(application?.ceac_app_id_enc)).not.toMatch(/AA00BBBB12|BOGOTA/);

    const traveler = memory.tables.travelers.find((row) => row.id === travelerId) as TravelerRecord;
    const dek = await unwrapTravelerDek(traveler);
    const meta = decryptJson<{ applicationId: string; securityAnswer: string }>(
      typeof application?.ceac_app_id_enc === "string" ? application.ceac_app_id_enc : null,
      dek,
    );
    expect(meta?.applicationId).toBe("AA00BBBB12");
    expect(meta?.securityAnswer).toBe("BOGOTA");
    const savedEvent = memory.tables.event_logs.find((row) => row.type === "ceac_meta_saved");
    expect(savedEvent?.payload_min).toEqual({ saved: true });
    expect(JSON.stringify(savedEvent?.payload_min)).not.toMatch(/BB12|AA00|BOGOTA/);
  });

  it("blocks signing while a red flag is open and signs after payment when clear", async () => {
    authed();
    const travelerId = await readyTraveler();
    await markPaid(travelerId);
    const memory = memoryRef.current!;
    const application = memory.tables.applications.find((row) => row.traveler_id === travelerId);
    memory.tables.coherence_flags.push({
      id: crypto.randomUUID(),
      application_id: application?.id,
      source: "regla",
      severity: "roja",
      axis: "coherencia",
      resolved_at: null,
    });

    const { POST } = await import("@/app/api/ds160/[travelerId]/sign/route");
    const blocked = await POST(new Request("http://localhost/sign", { method: "POST" }), {
      params: Promise.resolve({ travelerId }),
    });
    expect(blocked.status).toBe(409);

    memory.tables.coherence_flags = [];
    const signed = await POST(new Request("http://localhost/sign", { method: "POST" }), {
      params: Promise.resolve({ travelerId }),
    });
    expect(signed.status).toBe(200);
    expect(((await signed.json()) as { status: string }).status).toBe("firmado");
    expect(memory.tables.event_logs.some((row) => row.type === "ds160_signed")).toBe(true);
    expect(JSON.stringify(memory.tables.event_logs)).not.toMatch(/ERIKSSON|ANNA MARIA/);
  });

  it("returns 403 when the owner requests another adult companion answers", async () => {
    authed();
    const travelerId = await readyTraveler();
    const memory = memoryRef.current!;
    const groupId = String(memory.tables.travel_groups[0]?.id ?? "");
    const companionId = "c1111111-1111-1111-1111-111111111111";
    memory.tables.travelers.push({
      id: companionId,
      owner_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      dek_wrapped: null,
      dek_provider: "env",
      dek_version: 1,
      keep_vault: false,
      deleted_at: null,
    });
    memory.tables.group_members.push({
      group_id: groupId,
      traveler_id: companionId,
      role: "acompanante",
      is_minor: false,
      guardian_traveler_id: null,
    });
    memory.tables.applications.push({
      id: "c3333333-3333-3333-3333-333333333333",
      traveler_id: companionId,
      group_id: groupId,
      schema_id: "us-b1b2",
      schema_version: "2026.12.1",
      status: "pagado",
      ds160_enc: null,
      answers_enc: null,
    });
    await markPaid(travelerId);

    const { GET } = await import("@/app/api/ds160/route");
    const response = await GET(new Request(`http://localhost/api/ds160?travelerId=${companionId}`));
    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).not.toMatch(/answers|pages/);
  });
});

describe("checkout readiness and withdrawal", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  it("returns 409 before ds160_listo and creates an order at ds160_listo", async () => {
    authed();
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
        body: JSON.stringify({ kind: "ds160" }),
      }),
    );
    expect(created.status).toBe(200);
    expect(memoryRef.current?.tables.orders).toHaveLength(1);
  });

  it("allows withdrawal within five business days before PDF generation and blocks it after", async () => {
    authed();
    const travelerId = await readyTraveler();
    await markPaid(travelerId);
    const memory = memoryRef.current!;
    const order = memory.tables.orders[0];
    memory.tables.payments.push({
      id: crypto.randomUUID(),
      order_id: order?.id,
      provider_tx_id: "tx_test",
      status: "APPROVED",
      amount_in_cents: 19900000,
      created_at: new Date().toISOString(),
    });

    const withdrawal = await import("@/app/api/checkout/withdrawal/route");
    const allowed = await withdrawal.POST();
    expect(allowed.status).toBe(200);
    expect(memory.tables.event_logs.some((row) => row.type === "withdrawal_requested")).toBe(true);

    memory.tables.orders[0]!.status = "pagado";
    const pdf = await import("@/app/api/ds160/[travelerId]/pdf/route");
    const pdfResponse = await pdf.GET(new Request("http://localhost/pdf"), {
      params: Promise.resolve({ travelerId }),
    });
    expect(pdfResponse.status).toBe(200);
    expect(pdfResponse.headers.get("Content-Type")).toBe("application/pdf");
    const pdfBytes = Buffer.from(await pdfResponse.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const blocked = await withdrawal.POST();
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { reason: string }).reason).toBe("pdf_generated");
  });

  it("translates the free texts only after paying and keeps the other answers", async () => {
    authed();
    const travelerId = await readyTraveler();
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const params = { params: Promise.resolve({ travelerId }) };
    await PUT(
      new Request("http://localhost/answers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { workStatus: "unemployed", unemployedReason: "Cuido a mi mamá" } }),
      }),
      params,
    );
    const { POST } = await import("@/app/api/ds160/[travelerId]/translate/route");
    const translate = () => POST(new Request("http://localhost/translate", { method: "POST" }), params);
    expect((await translate()).status).toBe(409);

    await markPaid(travelerId);
    process.env.AI_GATEWAY_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"unemployedReason":"I take care of my mother"}' } }] }))),
    );
    try {
      expect(await (await translate()).json()).toEqual({ pending: 0, problem: null });
    } finally {
      vi.unstubAllGlobals();
      delete process.env.AI_GATEWAY_API_KEY;
    }
    const { GET } = await import("@/app/api/ds160/route");
    const guide = JSON.stringify(await (await GET(new Request(`http://localhost/api/ds160?travelerId=${travelerId}`))).json());
    expect(guide).toContain("I TAKE CARE OF MY MOTHER");
    const { GET: openDossier } = await import("@/app/api/expediente/route");
    expect(JSON.stringify(await (await openDossier(new Request("http://localhost/api/expediente"))).json())).not.toContain("translationsEn");
    expect(guide).toContain("ERIKSSON");
  });
});
