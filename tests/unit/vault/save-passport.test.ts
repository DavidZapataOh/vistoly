import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savePassportToVault } from "@/lib/vault/save-passport";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TRAVELER = "a1111111-1111-1111-1111-111111111111";
const FIELDS = {
  surnames: "ERIKSSON",
  givenNames: "ANNA MARIA",
  passportNumber: "L898902C3",
  nationality: "COL",
  birthDate: "1974-08-12",
  expiryDate: "2032-04-15",
  sex: "F" as const,
};
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");

describe("savePassportToVault image replacement", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
  });

  it("deletes the previous storage object when a kept passport image is replaced", async () => {
    const memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: null,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    const admin = asAdminClient(memory) as never;

    const first = await savePassportToVault(admin, USER, "ana@example.com", {
      travelerId: TRAVELER,
      source: "manual",
      fields: FIELDS,
      checksPassed: true,
      keepImage: true,
      imageBase64: JPEG,
    });
    expect(first.ok).toBe(true);
    const firstPath = memory.tables.vault_documents.find((row) => row.kind === "passport_image")
      ?.storage_path;
    expect(typeof firstPath).toBe("string");
    expect(memory.storage.has(String(firstPath))).toBe(true);

    const second = await savePassportToVault(admin, USER, "ana@example.com", {
      travelerId: TRAVELER,
      source: "manual",
      fields: FIELDS,
      checksPassed: true,
      keepImage: true,
      imageBase64: JPEG,
    });
    expect(second.ok).toBe(true);
    const secondPath = memory.tables.vault_documents.find((row) => row.kind === "passport_image")
      ?.storage_path;
    expect(typeof secondPath).toBe("string");
    expect(secondPath).not.toBe(firstPath);
    expect(memory.storage.has(String(firstPath))).toBe(false);
    expect(memory.storage.has(String(secondPath))).toBe(true);
    expect(memory.storage.size).toBe(1);
  });
});
