import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const travelerMaybeSingle = vi.fn();
const consentInsertSingle = vi.fn();
const profileMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      if (table === "profiles") {
        return {
          select() {
            return {
              eq() {
                return { maybeSingle: profileMaybeSingle };
              },
            };
          },
          insert: async () => ({ error: null }),
        };
      }
      if (table === "travelers") {
        return {
          select() {
            return {
              eq() {
                return { maybeSingle: travelerMaybeSingle };
              },
            };
          },
        };
      }
      if (table === "consent_logs") {
        return {
          insert() {
            return {
              select() {
                return { single: consentInsertSingle };
              },
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  }),
}));

const callerId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ownedTravelerId = "a1111111-1111-1111-1111-111111111111";
const foreignTravelerId = "b1111111-1111-1111-1111-111111111111";

function consentRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/consent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/consent traveler ownership", () => {
  beforeEach(() => {
    getClaims.mockReset();
    travelerMaybeSingle.mockReset();
    consentInsertSingle.mockReset();
    profileMaybeSingle.mockReset();
    getClaims.mockResolvedValue({
      data: { claims: { sub: callerId } },
      error: null,
    });
    profileMaybeSingle.mockResolvedValue({ data: { id: callerId }, error: null });
    consentInsertSingle.mockResolvedValue({
      data: {
        id: "c1111111-1111-1111-1111-111111111111",
        hash: "abc",
        purpose: "menor_representado",
        granted: true,
      },
      error: null,
    });
  });

  it("returns 400 for an invalid traveler UUID on menor_representado", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const response = await POST(
      consentRequest({
        purpose: "menor_representado",
        granted: true,
        travelerId: "not-a-uuid",
      }),
    );
    expect(response.status).toBe(400);
    expect(travelerMaybeSingle).not.toHaveBeenCalled();
    expect(consentInsertSingle).not.toHaveBeenCalled();
  });

  it("returns 400 when travelerId is sent with a non-minor purpose", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const response = await POST(
      consentRequest({
        purpose: "datos_sensibles",
        granted: true,
        travelerId: ownedTravelerId,
      }),
    );
    expect(response.status).toBe(400);
    expect(travelerMaybeSingle).not.toHaveBeenCalled();
    expect(consentInsertSingle).not.toHaveBeenCalled();
  });

  it("returns 403 when the traveler belongs to another user", async () => {
    travelerMaybeSingle.mockResolvedValue({
      data: { id: foreignTravelerId, owner_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" },
      error: null,
    });
    const { POST } = await import("@/app/api/consent/route");
    const response = await POST(
      consentRequest({
        purpose: "menor_representado",
        granted: true,
        travelerId: foreignTravelerId,
      }),
    );
    expect(response.status).toBe(403);
    expect(consentInsertSingle).not.toHaveBeenCalled();
  });

  it("returns 200 when the minor traveler is owned by the caller", async () => {
    travelerMaybeSingle.mockResolvedValue({
      data: { id: ownedTravelerId, owner_id: callerId },
      error: null,
    });
    const { POST } = await import("@/app/api/consent/route");
    const response = await POST(
      consentRequest({
        purpose: "menor_representado",
        granted: true,
        travelerId: ownedTravelerId,
      }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { purpose: string; granted: boolean };
    expect(payload.purpose).toBe("menor_representado");
    expect(payload.granted).toBe(true);
    expect(consentInsertSingle).toHaveBeenCalled();
  });
});
