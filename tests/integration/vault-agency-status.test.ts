import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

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

describe("vault status and agency portal", () => {
  beforeEach(() => {
    getClaims.mockReset();
    memoryRef.current = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
    });
  });

  it("returns vault status for the signed-in owner without leaking another traveler", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
    memoryRef.current!.tables.travelers.push(
      { id: "traveler-own", owner_id: USER, keep_vault: true, deleted_at: null },
      { id: "traveler-other", owner_id: "other", keep_vault: true, deleted_at: null },
    );
    memoryRef.current!.tables.vault_documents.push(
      { traveler_id: "traveler-own", kind: "passport", expires_at: "2030-01-01" },
      { traveler_id: "traveler-other", kind: "passport", expires_at: "2031-01-01" },
    );
    const { GET } = await import("@/app/api/vault/status/route");
    const response = await GET();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { keepVault: boolean; documents: Array<{ expiresAt: string }> };
    expect(body.keepVault).toBe(true);
    expect(body.documents).toEqual([{ kind: "passport", expiresAt: "2030-01-01" }]);
  });

  it("asks a signed-in user without an agency to finish onboarding", async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, email: "ana@example.com" } },
      error: null,
    });
    const { GET } = await import("@/app/api/agency/route");
    const response = await GET(new Request("http://localhost/api/agency"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { needsOnboarding?: boolean };
    expect(body.needsOnboarding).toBe(true);
  });
});
