import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { encryptWithDek, serializeCipher } from "@/lib/vault/crypto";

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
const TRAVELER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("GET /api/scan/answers", () => {
  beforeEach(() => {
    getClaims.mockReset();
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, is_anonymous: false } },
      error: null,
    });
  });

  it("returns the saved diagnosis for the signed-in owner", async () => {
    const provider = createEnvKeyProvider();
    const dek = Buffer.alloc(32, 7);
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    const answers = {
      purpose: "tourism",
      durationDays: 12,
      companion: "solo",
      occupation: "employed",
      tenure: "2y_5y",
      funding: "self",
      ties: ["work"],
      travelHistory: "latam",
      visaHistory: "first",
    };
    memoryRef.current = createMemoryAdmin({
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: wrapped.wrapped,
          dek_provider: wrapped.provider,
          dek_version: wrapped.version,
          deleted_at: null,
        },
      ],
      applications: [
        {
          id: "app-1",
          traveler_id: TRAVELER,
          group_id: "group-1",
          schema_id: "us-b1b2-co",
          schema_version: "1",
          answers_enc: serializeCipher(encryptWithDek(JSON.stringify(answers), dek, wrapped.version)),
        },
      ],
    });
    seedPersonalConsent(memoryRef.current, USER);

    const { GET } = await import("@/app/api/scan/answers/route");
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ answers: { purpose: "tourism", durationDays: 12 } });
  });
});
