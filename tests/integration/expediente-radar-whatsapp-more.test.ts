import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptWithDek, generateDek, serializeCipher } from "@/lib/vault/crypto";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { SENSITIVE_DATA_TEXT_VERSION } from "@/lib/vault/consent";
import { sendWhatsAppTemplate } from "@/lib/messaging/whatsapp";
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

describe("expediente passport prefills, radar patch, and WhatsApp fallback", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.CRON_SECRET = "cron-secret";
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  });

  it("prefills passport fields after sensitive consent and reopens a ready dossier", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const traveler = memoryRef.current!.tables.travelers.find((row) => row.id === hub.activeTravelerId)!;
    const provider = createEnvKeyProvider();
    const dek = await provider.unwrapDek(String(traveler.dek_wrapped), { travelerId: hub.activeTravelerId });
    memoryRef.current!.tables.consent_logs.push({
      id: "sensitive-1",
      subject_id: USER,
      purpose: "datos_sensibles",
      channel: "web",
      text_version: SENSITIVE_DATA_TEXT_VERSION,
      granted: true,
      created_at: "2026-12-01T00:00:00.000Z",
    });
    memoryRef.current!.tables.vault_documents.push({
      id: "passport-1",
      traveler_id: hub.activeTravelerId,
      kind: "passport_fields",
      ciphertext: serializeCipher(
        encryptWithDek(JSON.stringify({ passportNumber: "AB1234567", surnames: "PEREZ", givenNames: "ANA" }), dek, 1),
      ),
      storage_path: null,
      created_at: "2026-12-02T00:00:00.000Z",
    });

    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const saved = await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(saved.status).toBe(200);

    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    const first = await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(first.status).toBe(200);
    const second = await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(second.status).toBe(200);

    const broken = await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { email: "no-es-un-correo" } }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(broken.status).toBe(200);
    expect(memoryRef.current!.tables.applications[0]?.status).toBe("expediente");
  });

  it("rejects radar patches without a mandate and confirmation without a pending slot", async () => {
    const expediente = await import("@/app/api/expediente/route");
    await expediente.GET(new Request("http://localhost/api/expediente"));
    memoryRef.current!.tables.radar_subscriptions.push({
      id: "radar-1",
      owner_id: USER,
      group_id: memoryRef.current!.tables.travel_groups[0]?.id,
      status: "paused",
    });
    const radar = await import("@/app/api/radar/route");
    const resumed = await radar.PATCH(
      new Request("http://localhost/api/radar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resume", whatsappPhone: "123" }),
      }),
    );
    expect(resumed.status).toBe(403);

    const confirm = await import("@/app/api/radar/confirm/route");
    const missing = await confirm.POST(
      new Request("http://localhost/api/radar/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "keep_current" }),
      }),
    );
    expect(missing.status).toBe(409);
  });

  it("falls back to email when WhatsApp rejects the template and skips when there is no contact", async () => {
    process.env.WHATSAPP_ACCESS_TOKEN = "wa_test_token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
    const failed = await sendWhatsAppTemplate({
      admin: asAdminClient(memoryRef.current!) as never,
      userId: USER,
      email: "ana@example.com",
      phone: "573001112233",
      templateKey: "checkout_ready",
      templateName: "checkout_ready",
      subject: "Tu expediente está listo",
      text: "Puedes continuar al pago.",
      now: new Date("2026-12-14T15:00:00.000Z"),
      fetchImpl: (async () => {
        throw new Error("network");
      }) as typeof fetch,
    });
    expect(failed.channel).toBe("email");

    const skipped = await sendWhatsAppTemplate({
      admin: asAdminClient(memoryRef.current!) as never,
      userId: USER,
      email: null,
      phone: null,
      templateKey: "checkout_ready",
      templateName: "checkout_ready",
      subject: "Tu expediente está listo",
      text: "Puedes continuar al pago.",
      now: new Date("2026-12-14T15:00:00.000Z"),
    });
    expect(skipped).toEqual({ channel: "none", status: "skipped" });
  });

  it("marks a reconcile job failed when the internal reconcile call fails", async () => {
    memoryRef.current!.tables.background_jobs.push({
      id: "job-recon-fail",
      kind: "reconcile_payments",
      status: "queued",
      attempts: 0,
      max_attempts: 3,
      run_after: "2020-01-01T00:00:00.000Z",
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const { GET } = await import("@/app/api/cron/jobs/route");
    const response = await GET(
      new Request("http://localhost/api/cron/jobs", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { jobs: Array<{ kind: string; status: string }> };
    expect(body.jobs.some((job) => job.kind === "reconcile_payments" && job.status === "failed")).toBe(true);
  });

  it("creates a checkout workspace for a signed-in user who has not started a group", async () => {
    const { GET } = await import("@/app/api/checkout/route");
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ personalConsentGranted: true });
  });
});
