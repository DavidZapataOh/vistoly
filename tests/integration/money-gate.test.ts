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

async function travelerId() {
  const { GET } = await import("@/app/api/expediente/route");
  const hub = (await (await GET(new Request("http://localhost/api/expediente"))).json()) as {
    activeTravelerId: string;
  };
  return hub.activeTravelerId;
}

async function saveAnswers(id: string, answers: Record<string, unknown>) {
  const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
  return PUT(
    new Request(`http://localhost/api/expediente/${id}/answers`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    }),
    { params: Promise.resolve({ travelerId: id }) },
  );
}

async function review(id: string) {
  const { POST } = await import("@/app/api/expediente/[travelerId]/review/route");
  return POST(new Request("http://localhost/review", { method: "POST" }), {
    params: Promise.resolve({ travelerId: id }),
  });
}

describe("server money gate", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    delete process.env.BOLD_IDENTITY_KEY;
    delete process.env.BOLD_WEBHOOK_SECRET;
    delete process.env.VERCEL;
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    authed();
  });

  it("blocks ds160_listo, quote, and checkout when required values are invalid", async () => {
    const id = await travelerId();
    await saveAnswers(
      id,
      completeDs160Answers({
        email: "no-es-un-correo",
        birthDate: "2020-99-99",
        sex: "Z",
        primaryPhone: "abc",
        passportNumber: "!",
      }),
    );

    const reviewed = await review(id);
    const reviewBody = (await reviewed.json()) as { status: string; unlocked: boolean; missing: Array<{ id: string }> };
    expect(reviewBody.unlocked).toBe(false);
    expect(reviewBody.status).toBe("expediente");
    expect(reviewBody.missing.map((item) => item.id)).toEqual(
      expect.arrayContaining(["email", "birthDate", "sex", "primaryPhone", "passportNumber"]),
    );

    const groupId = String(memoryRef.current!.tables.travel_groups[0]?.id ?? "");
    const quote = await import("@/app/api/checkout/quote/route");
    const quoted = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId }),
      }),
    );
    expect(quoted.status).toBe(409);
    expect(((await quoted.json()) as { error: string }).error).toBe("dossier_not_ready");

    const checkout = await import("@/app/api/checkout/route");
    const paid = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ds160" }),
      }),
    );
    expect(paid.status).toBe(409);
    const paidBody = (await paid.json()) as { error: string; message?: string };
    expect(paidBody.error).toBe("dossier_not_ready");
    expect(paidBody.message).toMatch(/expediente/i);
    expect(JSON.stringify(paidBody)).not.toMatch(/no-es-un-correo|2020-99-99/);
    expect(memoryRef.current?.tables.orders).toHaveLength(0);
  });

  it("refuses the final DS-160 PDF when required answers were cleared after payment", async () => {
    const id = await travelerId();
    await saveAnswers(id, completeDs160Answers({ surnames: "ERIKSSON", givenNames: "ANNA MARIA" }));
    const ready = await review(id);
    expect(((await ready.json()) as { unlocked: boolean }).unlocked).toBe(true);

    const application = memoryRef.current!.tables.applications.find((row) => row.traveler_id === id);
    if (application) application.status = "pagado";
    memoryRef.current!.tables.orders.push({
      id: crypto.randomUUID(),
      group_id: application?.group_id,
      kind: "ds160",
      amount_cop: 199000,
      people_count: 1,
      reference: "vis_gate",
      status: "pagado",
      created_at: new Date().toISOString(),
    });

    await saveAnswers(id, { surnames: "", email: "" });

    const pdf = await import("@/app/api/ds160/[travelerId]/pdf/route");
    const pdfResponse = await pdf.GET(new Request("http://localhost/pdf"), {
      params: Promise.resolve({ travelerId: id }),
    });
    expect(pdfResponse.status).toBe(409);
    expect(((await pdfResponse.json()) as { error: string }).error).toBe("dossier_not_ready");
    expect(memoryRef.current?.tables.event_logs.some((row) => row.type === "ds160_final_generated")).toBe(false);
  });
});
