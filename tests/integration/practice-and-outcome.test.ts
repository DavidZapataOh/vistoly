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

async function seedReadyDossier() {
  const { GET } = await import("@/app/api/expediente/route");
  const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
    activeTravelerId: string;
  };
  const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
  await PUT(
    new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: completeDs160Answers({
          tripPurpose: "tourism",
          stayLengthDays: 14,
          payer: "self",
          travelingWithOthers: "no",
        }),
      }),
    }),
    { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
  );
  return hub.activeTravelerId;
}

describe("practice, outcome, sequences", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.CRON_SECRET = "cron-secret-value";
    delete process.env.KMS_KEY_ID;
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.RESEND_API_KEY;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  it("returns 401 for practice routes before parsing the body", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const evaluate = await import("@/app/api/practica/evaluate/route");
    const complete = await import("@/app/api/practica/complete/route");
    const practica = await import("@/app/api/practica/route");
    expect((await practica.GET(new Request("http://localhost/api/practica"))).status).toBe(401);
    expect(
      (
        await evaluate.POST(
          new Request("http://localhost/api/practica/evaluate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{not-json",
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await complete.POST(
          new Request("http://localhost/api/practica/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{not-json",
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("loads cards, evaluates answers, and records a PII-free completion event", async () => {
    authed();
    const travelerId = await seedReadyDossier();
    const practica = await import("@/app/api/practica/route");
    const loaded = await practica.GET(new Request(`http://localhost/api/practica?travelerId=${travelerId}`));
    expect(loaded.status).toBe(200);
    const payload = (await loaded.json()) as { ready: boolean; cards: Array<{ id: string }> };
    expect(payload.ready).toBe(true);
    expect(payload.cards.length).toBeGreaterThan(0);

    const evaluate = await import("@/app/api/practica/evaluate/route");
    const judged = await evaluate.POST(
      new Request("http://localhost/api/practica/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: "stay",
          answer: "Voy 14 días y regreso a Colombia.",
          travelerId,
        }),
      }),
    );
    expect(judged.status).toBe(200);
    const verdict = (await judged.json()) as { verdict: string; reasonEs: string };
    expect(["Clara", "Genera dudas"]).toContain(verdict.verdict);
    expect(JSON.stringify(verdict)).not.toMatch(/\d+\s*%/);

    const complete = await import("@/app/api/practica/complete/route");
    const done = await complete.POST(
      new Request("http://localhost/api/practica/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardsCompleted: payload.cards.length, mode: "typed", travelerId }),
      }),
    );
    expect(done.status).toBe(200);
    const event = memoryRef.current?.tables.event_logs.find((row) => row.type === "practice_session_done");
    expect(event?.payload_min).toEqual({ cardsCompleted: payload.cards.length, mode: "typed" });
    expect(JSON.stringify(event?.payload_min)).not.toMatch(/ERIKSSON|turismo|14/);
  });

  it("records a 214(b) outcome and starts a free second attempt", async () => {
    authed();
    const travelerId = await seedReadyDossier();
    const application = memoryRef.current!.tables.applications.find((row) => row.traveler_id === travelerId);
    if (application) application.status = "firmado";

    const outcome = await import("@/app/api/expediente/[travelerId]/outcome/route");
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const unauth = await outcome.POST(
      new Request(`http://localhost/api/expediente/${travelerId}/outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
      { params: Promise.resolve({ travelerId }) },
    );
    expect(unauth.status).toBe(401);

    authed();
    const reported = await outcome.POST(
      new Request(`http://localhost/api/expediente/${travelerId}/outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome: "negada_214b", interviewDate: "2026-12-10" }),
      }),
      { params: Promise.resolve({ travelerId }) },
    );
    expect(reported.status).toBe(200);
    expect(((await reported.json()) as { status: string }).status).toBe("negada_214b");
    const denied = memoryRef.current!.tables.applications.find((row) => row.traveler_id === travelerId);
    expect(denied?.status).toBe("negada_214b");
    expect(typeof denied?.interview_reported_at).toBe("string");

    const second = await import("@/app/api/expediente/[travelerId]/second-attempt/route");
    const started = await second.POST(new Request("http://localhost/second", { method: "POST" }), {
      params: Promise.resolve({ travelerId }),
    });
    expect(started.status).toBe(200);
    const attempts = memoryRef.current!.tables.applications.filter((row) => row.traveler_id === travelerId);
    expect(attempts).toHaveLength(2);
    const next = attempts.find((row) => row.is_second_attempt === true);
    expect(next?.previous_application_id).toBe(denied?.id);
    expect(next?.status).toBe("expediente");
  });

  it("rejects cron sequence calls without a matching CRON_SECRET", async () => {
    const cron = await import("@/app/api/cron/sequences/route");
    expect((await cron.POST(new Request("http://localhost/api/cron/sequences", { method: "POST" }))).status).toBe(401);
    expect(
      (
        await cron.POST(
          new Request("http://localhost/api/cron/sequences", {
            method: "POST",
            headers: { authorization: "Bearer wrong-secret-value" },
          }),
        )
      ).status,
    ).toBe(401);
    const ok = await cron.POST(
      new Request("http://localhost/api/cron/sequences", {
        method: "POST",
        headers: { authorization: "Bearer cron-secret-value" },
      }),
    );
    expect(ok.status).toBe(200);
  });
});
