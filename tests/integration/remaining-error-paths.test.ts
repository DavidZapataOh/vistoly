import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drainQueuedMessages } from "@/lib/messaging/drain";
import { HttpAisTransport } from "@/lib/ais-radar/transport";
import { AisSessionExpiredError, AisTransientError } from "@/lib/ais-radar/types";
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

describe("remaining server error paths", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    process.env.BOLD_ENV = "sandbox";
    delete process.env.KMS_KEY_ID;
    delete process.env.AIS_TRANSPORT_MODE;
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
  });

  it("replaces open rule flags on a second save and ignores a corrupt passport document", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    memoryRef.current!.tables.vault_documents.push({
      id: "bad-passport",
      traveler_id: hub.activeTravelerId,
      kind: "passport_fields",
      ciphertext: "not-a-cipher",
      created_at: "2026-12-02T00:00:00.000Z",
    });
    memoryRef.current!.tables.consent_logs.push({
      id: "sensitive-bad",
      subject_id: USER,
      purpose: "datos_sensibles",
      granted: true,
      text_version: "2026-12-18.sensitive.v1",
      created_at: "2026-12-01T00:00:00.000Z",
    });
    const { PUT } = await import("@/app/api/expediente/[travelerId]/answers/route");
    const first = await PUT(
      new Request("http://localhost/answers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers({ email: "no-es-un-correo" }) }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(first.status).toBe(200);
    const second = await PUT(
      new Request("http://localhost/answers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeDs160Answers() }),
      }),
      { params: Promise.resolve({ travelerId: hub.activeTravelerId }) },
    );
    expect(second.status).toBe(200);
  });

  it("rejects a minor guardian who is also a minor and fails when the traveler insert fails", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const { POST } = await import("@/app/api/grupo/members/route");
    const added = await POST(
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
    const minorId = memoryRef.current!.tables.group_members.find((row) => row.is_minor)?.traveler_id as string;
    const nested = await POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: minorId,
          guardianConsent: true,
        }),
      }),
    );
    expect(nested.status).toBe(400);

    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      failOn: [{ table: "travelers", op: "insert" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
    await expediente.GET(new Request("http://localhost/api/expediente"));
    const failed = await POST(
      new Request("http://localhost/api/grupo/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMinor: true,
          guardianTravelerId: memoryRef.current.tables.group_members[0]?.traveler_id,
          guardianConsent: true,
        }),
      }),
    );
    expect(failed.status).toBe(500);
  });

  it("loads radar events after activation and rejects a non-string WhatsApp phone", async () => {
    const expediente = await import("@/app/api/expediente/route");
    await expediente.GET(new Request("http://localhost/api/expediente"));
    const radar = await import("@/app/api/radar/route");
    const activated = await radar.POST(
      new Request("http://localhost/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mandateAccepted: true,
          aisEmail: "radar@example.com",
          aisPassword: "secret",
          scheduleId: "12345",
          currentAppointmentDate: "2026-08-20",
          targetMinDate: "2026-04-01",
          targetMaxDate: "2026-07-01",
          whatsappPhone: "+573001112233",
        }),
      }),
    );
    expect(activated.status).toBe(200);
    const state = await radar.GET();
    const body = (await state.json()) as { events: unknown[]; hasWhatsAppPhone: boolean };
    expect(body.events.length).toBeGreaterThan(0);
    expect(body.hasWhatsAppPhone).toBe(true);

    const badPhone = await radar.PATCH(
      new Request("http://localhost/api/radar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappPhone: 123 }),
      }),
    );
    expect(badPhone.status).toBe(400);
  });

  it("rejects a duplicate agency RNT and a non-owner profile edit", async () => {
    const { onboardAgency, updateAgencyProfile } = await import("@/lib/agencies/portal");
    const admin = asAdminClient(memoryRef.current!) as never;
    const first = await onboardAgency(admin, USER, "ana@example.com", { name: "Viajes Andes", rntNumber: "12345" });
    expect(first.ok).toBe(true);
    const other = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    memoryRef.current!.tables.profiles.push({ id: other, email: "otra@example.com" });
    await expect(
      onboardAgency(admin, other, "otra@example.com", { name: "Otra", rntNumber: "12345" }),
    ).resolves.toMatchObject({ ok: false, status: 409 });

    if (first.ok) {
      memoryRef.current!.tables.agency_members.push({
        agency_id: first.agencyId,
        user_id: other,
        role: "staff",
      });
      await expect(updateAgencyProfile(admin, other, { name: "Nombre nuevo" })).resolves.toMatchObject({
        ok: false,
        status: 403,
      });
    }
  });

  it("throws when the drain lease RPC fails for a reason other than a missing function", async () => {
    const admin = asAdminClient(memoryRef.current!) as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
    };
    const original = admin.rpc.bind(admin);
    admin.rpc = async (fn, args) => {
      if (fn === "try_acquire_drain_lease") return { data: null, error: { message: "lease exploded" } };
      return original(fn, args);
    };
    await expect(drainQueuedMessages(admin as never, new Date("2026-12-14T15:00:00.000Z"))).rejects.toThrow(
      "lease exploded",
    );
  });

  it("refuses live AIS requests without a proxy and maps a sign-in continue page to session expiry", async () => {
    process.env.AIS_TRANSPORT_MODE = "live";
    const bare = new HttpAisTransport(async () => new Response("ok"));
    await expect(bare.readConfirmedAppointment({ sessionCookie: "s", scheduleId: "1" })).rejects.toBeInstanceOf(
      AisTransientError,
    );
    delete process.env.AIS_TRANSPORT_MODE;

    const transport = new HttpAisTransport(async () =>
      new Response('<form action="/users/sign_in"><input name="user[password]"></form>', { status: 200 }),
    );
    await expect(
      transport.readConfirmedAppointment({ sessionCookie: "s", scheduleId: "1" }),
    ).rejects.toBeInstanceOf(AisSessionExpiredError);
  });

  it("returns 500 from scan reads when the admin client throws an unexpected error", async () => {
    const { GET } = await import("@/app/api/scan/answers/route");
    getClaims.mockRejectedValue(new Error("claims exploded"));
    const response = await GET();
    expect(response.status).toBe(500);
  });

  it("blocks signing a paid dossier that is not ready and keeps checkout pending when the listo dossier is incomplete", async () => {
    const expediente = await import("@/app/api/expediente/route");
    const hub = (await (await expediente.GET(new Request("http://localhost/api/expediente"))).json()) as {
      activeTravelerId: string;
    };
    const application = memoryRef.current!.tables.applications[0]!;
    application.status = "pagado";
    const { POST } = await import("@/app/api/ds160/[travelerId]/sign/route");
    const blocked = await POST(new Request("http://localhost/sign", { method: "POST" }), {
      params: Promise.resolve({ travelerId: hub.activeTravelerId }),
    });
    expect(blocked.status).toBe(409);

    application.status = "ds160_listo";
    const quote = await import("@/app/api/checkout/quote/route");
    const quoted = await quote.POST(
      new Request("http://localhost/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: memoryRef.current!.tables.travel_groups[0]?.id }),
      }),
    );
    expect(quoted.status).toBe(409);
  });
});
