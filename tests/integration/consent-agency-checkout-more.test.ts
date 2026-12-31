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
    from: (table: string) => asAdminClient(memoryRef.current!).from(table),
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("consent, agency routes, and paid checkout reuse", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    delete process.env.KMS_KEY_ID;
    memoryRef.current = createMemoryAdmin();
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  it("creates a profile on first consent and reads the latest grants", async () => {
    const consent = await import("@/app/api/consent/route");
    const saved = await consent.POST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.8" },
        body: JSON.stringify({ purpose: "datos_personales", granted: true, channel: "web" }),
      }),
    );
    expect(saved.status).toBe(200);
    expect(memoryRef.current!.tables.profiles.some((row) => row.id === USER)).toBe(true);

    const read = await consent.GET();
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toMatchObject({ datos_personales: true });

    const minor = await consent.POST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: "menor_representado",
          granted: true,
          travelerId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
        }),
      }),
    );
    expect(minor.status).toBe(404);
  });

  it("rejects invalid agency bodies and updates a valid profile", async () => {
    seedPersonalConsent(memoryRef.current!, USER);
    memoryRef.current!.tables.profiles.push({ id: USER, email: "ana@example.com" });
    const agency = await import("@/app/api/agency/route");
    const badPost = await agency.POST(new Request("http://localhost/api/agency", { method: "POST", body: "{" }));
    expect(badPost.status).toBe(400);
    const created = await agency.POST(
      new Request("http://localhost/api/agency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Viajes Andes", rntNumber: "12345", brandAccentHex: "#112233" }),
      }),
    );
    expect(created.status).toBe(200);
    const badPatch = await agency.PATCH(new Request("http://localhost/api/agency", { method: "PATCH", body: "{" }));
    expect(badPatch.status).toBe(400);
    const patched = await agency.PATCH(
      new Request("http://localhost/api/agency", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Viajes Andes SAS", brandAccentHex: null }),
      }),
    );
    expect(patched.status).toBe(200);
    expect(memoryRef.current!.tables.agencies[0]?.name).toBe("Viajes Andes SAS");
  });

  it("returns an already paid checkout without creating a new Bold link", async () => {
    memoryRef.current!.tables.profiles.push({ id: USER, email: "ana@example.com" });
    seedPersonalConsent(memoryRef.current!, USER);
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    await PUT(
      new Request(`http://localhost/api/expediente/${hub.activeTravelerId}/answers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
    await review(new Request("http://localhost/review", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    const groupId = memoryRef.current!.tables.travel_groups[0]?.id as string;
    memoryRef.current!.tables.orders.push({
      id: "order-paid",
      group_id: groupId,
      kind: "ds160",
      status: "pagado",
      reference: "vis_paid",
      amount_cop: 199000,
      payment_link: "LNK_PAID",
    });
    const checkout = await import("@/app/api/checkout/route");
    const response = await checkout.POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        body: "{",
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ paid: true, orderId: "order-paid", redirectTo: "/ds160" });
  });
});
