import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptDs160Answers } from "@/lib/expediente/crypto-answers";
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

describe("expediente and grupo APIs", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    delete process.env.AI_GATEWAY_API_KEY;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  it("returns 401 before parsing a malformed answers body", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const response = await PUT(
      new Request("http://localhost/api/expediente/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/answers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
      { params: Promise.resolve({ travelerId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }) },
    );
    expect(response.status).toBe(401);
  });

  it("returns 401 for unauthenticated expediente and grupo reads", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const expediente = await import("@/app/api/expediente/route");
    const grupo = await import("@/app/api/grupo/route");
    expect((await expediente.GET(new Request("http://localhost/api/expediente"))).status).toBe(401);
    expect((await grupo.GET()).status).toBe(401);
  });

  it("rejects anonymous sessions on expediente and grupo APIs", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, is_anonymous: true } },
      error: null,
    });
    const expediente = await import("@/app/api/expediente/route");
    const grupo = await import("@/app/api/grupo/route");
    expect((await expediente.GET(new Request("http://localhost/api/expediente"))).status).toBe(401);
    expect((await grupo.GET()).status).toBe(401);
  });

  it("refuses expediente and grupo access until the latest personal consent is granted", async () => {
    authed();
    memoryRef.current!.tables.consent_logs = [];
    const expediente = await import("@/app/api/expediente/route");
    const grupo = await import("@/app/api/grupo/route");
    const denied = await expediente.GET(new Request("http://localhost/api/expediente"));
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toEqual({ error: "consent_required" });
    expect((await grupo.GET()).status).toBe(403);

    memoryRef.current!.tables.consent_logs.push({
      id: "consent-revoked",
      subject_id: USER,
      purpose: "datos_personales",
      channel: "web",
      text_version: "2026-12-18.personal.v1",
      granted: false,
      created_at: "2026-12-29T00:00:00.000Z",
    });
    expect((await expediente.GET(new Request("http://localhost/api/expediente"))).status).toBe(403);
  });

  it("loads the hub, saves encrypted answers, and keeps progress counts only", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const hubResponse = await GET(new Request("http://localhost/api/expediente"));
    expect(hubResponse.status).toBe(200);
    const hub = (await hubResponse.json()) as {
      activeTravelerId: string;
      active: { status: string; answers: Record<string, unknown> | null };
    };
    expect(hub.active?.status).toBe("expediente");

    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const save = await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "ERIKSSON", givenNames: "ANNA MARIA" } }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(save.status).toBe(200);
    const saved = (await save.json()) as { progress: { chapters_done: number; chapters_total: number } };
    expect(saved.progress.chapters_total).toBe(10);
    expect(JSON.stringify(saved.progress)).not.toMatch(/ERIKSSON|ANNA MARIA/);

    const stored = memoryRef.current?.tables.applications[0];
    expect(typeof stored?.ds160_enc).toBe("string");
    expect(String(stored?.ds160_enc)).not.toMatch(/ERIKSSON/);
  });

  it("blocks ds160_listo when required fields are missing and unlocks it when complete", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };

    const { POST } = await import("@/app/api/expediente/[travelerId]/review/route");
    const blocked = await POST(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(blocked.status).toBe(200);
    const blockedBody = (await blocked.json()) as {
      status: string;
      unlocked: boolean;
      missing: unknown[];
      aiStatus: string;
    };
    expect(blockedBody.unlocked).toBe(false);
    expect(blockedBody.status).toBe("expediente");
    expect(blockedBody.missing.length).toBeGreaterThan(0);
    expect(blockedBody.aiStatus).toBe("skipped");

    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );

    const ready = await POST(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    const readyBody = (await ready.json()) as { status: string; unlocked: boolean; missing: unknown[] };
    expect(readyBody.missing).toEqual([]);
    expect(readyBody.unlocked).toBe(true);
    expect(readyBody.status).toBe("ds160_listo");
  });

  it("keeps every answer when several saves arrive at once", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const { activeTravelerId } = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as { activeTravelerId: string };
    const patches = [{ surnames: "RUIZ" }, { givenNames: "ANA" }, { homeStreet: "Calle 1" }];
    const statuses = await Promise.all(
      patches.map(async (answers) =>
        (
          await PUT(new Request("http://localhost/answers", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers }) }), {
            params: Promise.resolve({ travelerId: activeTravelerId }),
          })
        ).status,
      ),
    );
    expect(statuses).toEqual([200, 200, 200]);
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as { active: { answers: Record<string, string> } };
    expect(hub.active.answers).toMatchObject(Object.assign({}, ...patches));
  });

  it("prices a three-person group at COP 497.000 plus USD 185 × 3", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };

    const members = await import("@/app/api/grupo/members/route");
    for (let index = 0; index < 2; index += 1) {
      const added = await members.POST(
        new Request("http://localhost/api/grupo/members", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            isMinor: true,
            guardianTravelerId: hub.activeTravelerId,
            guardianConsent: true,
          }),
        }),
      );
      expect(added.status).toBe(200);
    }

    const grupo = await import("@/app/api/grupo/route");
    const response = await grupo.GET();
    const body = (await response.json()) as {
      members: unknown[];
      pricing: { people: number; serviceTotalCop: number; consularFeeUsd: number; consularFeeLabel: string };
    };
    expect(body.members).toHaveLength(3);
    expect(body.pricing.people).toBe(3);
    expect(body.pricing.serviceTotalCop).toBe(497000);
    expect(body.pricing.consularFeeUsd).toBe(555);
    expect(body.pricing.consularFeeLabel).toBe("USD 185 × 3");

    const remove = await import("@/app/api/grupo/members/[memberId]/route");
    const blocked = await remove.DELETE(new Request("http://localhost/delete", { method: "DELETE" }), {
      params: Promise.resolve({ memberId: hub.activeTravelerId }),
    });
    expect(blocked.status).toBe(400);
  });

  it("requires guardian consent before adding a minor", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const members = await import("@/app/api/grupo/members/route");
    const denied = await members.POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isMinor: true, guardianTravelerId: hub.activeTravelerId, guardianConsent: false }),
      }),
    );
    expect(denied.status).toBe(400);

    const added = await members.POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: hub.activeTravelerId,
          guardianConsent: true,
          givenNames: "LUCIA",
        }),
      }),
    );
    expect(added.status).toBe(200);
    const consent = memoryRef.current?.tables.consent_logs.find((row) => row.purpose === "menor_representado");
    expect(consent?.granted).toBe(true);
  });

  it("saves a minor dossier without changing the titular answers", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const titularHub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };

    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    await PUT(
      new Request(`http://localhost/api/expediente/${titularHub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "TITULAR" } }),
      }),
      { params: Promise.resolve({ travelerId: titularHub.activeTravelerId }) },
    );

    const members = await import("@/app/api/grupo/members/route");
    const added = await members.POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: titularHub.activeTravelerId,
          guardianConsent: true,
          givenNames: "LUCIA",
        }),
      }),
    );
    const addedBody = (await added.json()) as { travelerId: string };
    expect(added.status).toBe(200);

    const minorHub = (await (
      await GET(new Request(`http://localhost/api/expediente?travelerId=${addedBody.travelerId}`))
    ).json()) as { activeTravelerId: string; active: { canReadAnswers: boolean; answers: { surnames?: string } | null } };
    expect(minorHub.activeTravelerId).toBe(addedBody.travelerId);
    expect(minorHub.active?.canReadAnswers).toBe(true);

    const saved = await PUT(
      new Request(`http://localhost/api/expediente/${addedBody.travelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "MENOR" } }),
      }),
      { params: Promise.resolve({ travelerId: addedBody.travelerId }) },
    );
    expect(saved.status).toBe(200);

    const memory = memoryRef.current!;
    async function answersFor(travelerId: string) {
      const traveler = memory.tables.travelers.find((row) => row.id === travelerId) as TravelerRecord;
      const application = memory.tables.applications.find((row) => row.traveler_id === travelerId);
      const dek = await unwrapTravelerDek(traveler);
      return decryptDs160Answers(typeof application?.ds160_enc === "string" ? application.ds160_enc : null, dek);
    }

    expect((await answersFor(addedBody.travelerId)).surnames).toBe("MENOR");
    expect((await answersFor(titularHub.activeTravelerId)).surnames).toBe("TITULAR");
  });

  it("returns status to expediente after a breaking edit and keeps checkout closed", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const { POST } = await import("@/app/api/expediente/[travelerId]/review/route");

    await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    const ready = await POST(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(((await ready.json()) as { unlocked: boolean }).unlocked).toBe(true);

    const unlockedHub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      readyForCheckout: boolean;
    };
    expect(unlockedHub.readyForCheckout).toBe(true);

    await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "" } }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );

    const broken = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      readyForCheckout: boolean;
      active: { status: string };
    };
    expect(broken.active.status).toBe("expediente");
    expect(broken.readyForCheckout).toBe(false);
    expect(memoryRef.current?.tables.event_logs.some((row) => row.type === "ds160_reopened")).toBe(true);

    const again = await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "" } }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(again.status).toBe(200);
    expect(((await again.json()) as { status: string }).status).toBe("expediente");

    const blocked = await POST(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    const blockedBody = (await blocked.json()) as { unlocked: boolean; missing: unknown[] };
    expect(blockedBody.unlocked).toBe(false);
    expect(blockedBody.missing.length).toBeGreaterThan(0);
  });

  it("does not reopen a paid dossier when answers are edited", async () => {
    authed();
    const { GET } = await import("@/app/api/expediente/route");
    const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const { POST } = await import("@/app/api/expediente/[travelerId]/review/route");
    await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    await POST(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });

    const application = memoryRef.current!.tables.applications.find((row) => row.traveler_id === hub.activeTravelerId);
    if (application) application.status = "pagado";
    memoryRef.current!.tables.orders.push({
      id: crypto.randomUUID(),
      group_id: application?.group_id,
      kind: "ds160",
      amount_cop: 199000,
      people_count: 1,
      reference: "vis_paid_keep",
      status: "pagado",
      created_at: new Date().toISOString(),
    });

    const saved = await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { surnames: "" } }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { status: string }).status).toBe("pagado");
    expect(memoryRef.current?.tables.applications.find((row) => row.traveler_id === hub.activeTravelerId)?.status).toBe(
      "pagado",
    );
  });
});
