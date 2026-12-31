import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { generateDek } from "@/lib/vault/crypto";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";
import { seedPersonalConsent } from "../../helpers/personal-consent";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const hasCurrentSensitiveConsent = vi.fn();
const hasMinorRepresentationConsent = vi.fn();
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

vi.mock("@/lib/vault/sensitive-consent", () => ({
  hasCurrentSensitiveConsent,
  hasMinorRepresentationConsent,
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TRAVELER = "a1111111-1111-1111-1111-111111111111";
const FIELDS = {
  surnames: "ERIKSSON",
  givenNames: "ANNA MARIA",
  passportNumber: "L898902C3",
  nationality: "COL",
  birthDate: "1974-08-12",
  expiryDate: "2032-04-15",
  sex: "F",
};

describe("POST /api/vault/passport", () => {
  beforeEach(() => {
    getClaims.mockReset();
    hasCurrentSensitiveConsent.mockReset();
    hasMinorRepresentationConsent.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
    seedPersonalConsent(memoryRef.current, USER);
  });

  it("returns 401 when the request has no authenticated session", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(response.status).toBe(401);
    expect(hasCurrentSensitiveConsent).not.toHaveBeenCalled();
  });

  it("returns 401 before parsing malformed JSON when the session is missing", async () => {
    getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
    );
    expect(response.status).toBe(401);
    expect(hasCurrentSensitiveConsent).not.toHaveBeenCalled();
  });

  it("rejects anonymous sessions before storing passport data", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, is_anonymous: true } },
      error: null,
    });
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelerId: TRAVELER,
          source: "manual",
          fields: FIELDS,
          checksPassed: false,
        }),
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns 403 when personal-data consent is missing", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER } },
      error: null,
    });
    memoryRef.current!.tables.consent_logs = [];
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelerId: TRAVELER,
          source: "manual",
          fields: FIELDS,
          checksPassed: false,
        }),
      }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "consent_required" });
    expect(hasCurrentSensitiveConsent).not.toHaveBeenCalled();
  });

  it("returns 403 when sensitive consent is missing or revoked", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER } },
      error: null,
    });
    hasCurrentSensitiveConsent.mockResolvedValue(false);
    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelerId: TRAVELER,
          source: "manual",
          fields: FIELDS,
          checksPassed: false,
        }),
      }),
    );
    expect(response.status).toBe(403);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toMatch(/datos sensibles/i);
    expect(payload.error).toMatch(/mano/i);
  });

  it("returns 403 when saving a minor without guardian consent", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: USER } }, error: null });
    hasCurrentSensitiveConsent.mockResolvedValue(true);
    hasMinorRepresentationConsent.mockResolvedValue(false);
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    seedPersonalConsent(memoryRef.current, USER);
    memoryRef.current.tables.group_members.push({
      group_id: "g1111111-1111-1111-1111-111111111111",
      traveler_id: TRAVELER,
      role: "acompanante",
      is_minor: true,
      guardian_traveler_id: "b1111111-1111-1111-1111-111111111111",
    });

    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelerId: TRAVELER,
          source: "manual",
          fields: FIELDS,
          checksPassed: false,
        }),
      }),
    );
    expect(response.status).toBe(403);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toMatch(/menor/i);
  });

  it("encrypts passport fields for the owner and stores a 180-day expiry", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: USER } }, error: null });
    hasCurrentSensitiveConsent.mockResolvedValue(true);
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    seedPersonalConsent(memoryRef.current, USER);

    const { POST } = await import("@/app/api/vault/passport/route");
    const response = await POST(
      new Request("http://localhost/api/vault/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelerId: TRAVELER,
          source: "mrz",
          fields: FIELDS,
          checksPassed: true,
          mrz: "P<COLERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        }),
      }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { ok: boolean; travelerId: string };
    expect(payload.ok).toBe(true);
    expect(payload.travelerId).toBe(TRAVELER);
    const stored = memoryRef.current.tables.vault_documents;
    expect(stored.some((row) => row.kind === "passport_fields" && typeof row.ciphertext === "string")).toBe(true);
    expect(stored.some((row) => row.kind === "mrz")).toBe(true);
    const fieldsRow = stored.find((row) => row.kind === "passport_fields");
    expect(String(fieldsRow?.ciphertext)).not.toContain("L898902C3");
    expect(fieldsRow?.expires_at).toBeTruthy();
    const expires = new Date(String(fieldsRow?.expires_at)).getTime();
    const deltaDays = (expires - Date.now()) / (24 * 60 * 60 * 1000);
    expect(deltaDays).toBeGreaterThan(179);
    expect(deltaDays).toBeLessThan(181);
    expect(memoryRef.current.tables.event_logs[0]?.payload_min).toEqual(
      expect.not.objectContaining({ passportNumber: "L898902C3" }),
    );
  });
});
