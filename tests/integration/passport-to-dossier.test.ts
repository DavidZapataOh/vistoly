import { randomBytes } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/vault/sensitive-consent", () => ({
  hasCurrentSensitiveConsent: async () => true,
  hasMinorRepresentationConsent: async () => true,
}));
const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: USER, email: "ana@example.com" } }, error: null }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => asAdminClient(memoryRef.current!) }));

const json = (method: string, body: unknown) =>
  new Request("http://localhost", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
  delete process.env.KMS_KEY_ID;
  memoryRef.current = createMemoryAdmin({ profiles: [{ id: USER, email: "ana@example.com" }] });
  seedPersonalConsent(memoryRef.current, USER);
});

it("a scan replaces what was half typed and keeps the country code", async () => {
  const { GET } = await import("@/app/api/expediente/route");
  const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
  const { POST } = await import("@/app/api/vault/passport/route");
  const hub = async () =>
    (await (await GET(new Request("http://localhost/api/expediente"))).json()) as { activeTravelerId: string; active: { answers: Record<string, unknown> } };
  const { activeTravelerId } = await hub();
  await PUT(json("PUT", { answers: { surnames: "GO", passportNumber: "", birthCity: "Cali" } }), { params: Promise.resolve({ travelerId: activeTravelerId }) });
  const fields = { surnames: "GOMEZ RUIZ", givenNames: "ANA", passportNumber: "AX123456", nationality: "Colombiana", birthDate: "1990-04-12", expiryDate: "2032-08-20", sex: "F" };
  expect((await POST(json("POST", { source: "mrz", checksPassed: true, fields }))).status).toBe(200);
  expect((await hub()).active.answers).toMatchObject({
    surnames: "GOMEZ RUIZ",
    passportNumber: "AX123456",
    nationality: "COL",
    sex: "F",
    passportExpiryDate: "2032-08-20",
    birthCity: "Cali",
  });
});
