import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptBytes } from "@/lib/vault/bytes";
import { decryptWithDek, encryptWithDek, generateDek, parseCipher, serializeCipher } from "@/lib/vault/crypto";
import { createEnvKeyProvider } from "@/lib/vault/keys/env-provider";
import { cryptoShredAccount } from "@/lib/vault/delete-account";
import { exportSubjectData } from "@/lib/vault/export-data";
import { runVaultRetention } from "@/lib/vault/retention";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TRAVELER = "a1111111-1111-1111-1111-111111111111";
const OTHER_TRAVELER = "b1111111-1111-1111-1111-111111111111";

describe("vault data-subject rights", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
  });

  it("exports only the caller's decrypted records", async () => {
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    const otherDek = generateDek();
    const otherWrapped = await provider.wrapDek(otherDek, { travelerId: OTHER_TRAVELER });
    const cipher = serializeCipher(encryptWithDek(JSON.stringify({ passportNumber: "L898902C3" }), dek, 1));
    const otherCipher = serializeCipher(
      encryptWithDek(JSON.stringify({ passportNumber: "ZZ0000000" }), otherDek, 1),
    );

    const memory = createMemoryAdmin({
      profiles: [
        { id: USER, email: "ana@example.com", created_at: "2026-01-01T00:00:00.000Z" },
        { id: OTHER, email: "otra@example.com", created_at: "2026-01-01T00:00:00.000Z" },
      ],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          country_origin: "CO",
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
        {
          id: OTHER_TRAVELER,
          owner_id: OTHER,
          country_origin: "CO",
          dek_wrapped: otherWrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
      documents: [
        {
          id: "d1",
          traveler_id: TRAVELER,
          kind: "passport_fields",
          ciphertext: cipher,
          storage_path: null,
          expires_at: "2027-01-01T00:00:00.000Z",
          created_at: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "d2",
          traveler_id: OTHER_TRAVELER,
          kind: "passport_fields",
          ciphertext: otherCipher,
          storage_path: null,
          expires_at: "2027-01-01T00:00:00.000Z",
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
      consents: [
        {
          id: "c1",
          subject_id: USER,
          purpose: "datos_sensibles",
          channel: "web",
          text_version: "2026-12-18.sensitive.v1",
          granted: true,
          created_at: "2026-01-01T00:00:00.000Z",
          traveler_id: null,
        },
      ],
    });

    const exported = await exportSubjectData(asAdminClient(memory) as never, USER);
    expect(exported.profile.email).toBe("ana@example.com");
    expect(exported.travelers).toHaveLength(1);
    expect(exported.vaultDocuments).toHaveLength(1);
    expect(exported.vaultDocuments[0]?.content).toEqual({ passportNumber: "L898902C3" });
    expect(exported.vaultDocuments[0]?.image).toBeNull();
    expect(JSON.stringify(exported)).not.toContain("ZZ0000000");
    expect(JSON.stringify(exported)).not.toContain("otra@example.com");
  });

  it("includes a decrypted passport image in the export when one was stored", async () => {
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x00, 0x01]);
    const storagePath = `traveler/${TRAVELER}/passport-export.bin`;
    const memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com", created_at: "2026-01-01T00:00:00.000Z" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          country_origin: "CO",
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: false,
          deleted_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
      documents: [
        {
          id: "img-1",
          traveler_id: TRAVELER,
          kind: "passport_image",
          ciphertext: null,
          storage_path: storagePath,
          expires_at: "2027-01-01T00:00:00.000Z",
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    memory.storage.set(storagePath, encryptBytes(jpeg, dek));

    const exported = await exportSubjectData(asAdminClient(memory) as never, USER);
    expect(exported.vaultDocuments).toHaveLength(1);
    expect(exported.vaultDocuments[0]?.image).toEqual({
      mimeType: "image/jpeg",
      base64: jpeg.toString("base64"),
    });
  });

  it("crypto-shreds the traveler DEK so ciphertext can no longer be decrypted", async () => {
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    const cipher = encryptWithDek("L898902C3", dek, 1);
    const memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com", phone_enc: "secret" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: true,
          deleted_at: null,
        },
      ],
      documents: [
        {
          id: "d1",
          traveler_id: TRAVELER,
          kind: "passport_image",
          ciphertext: null,
          storage_path: `traveler/${TRAVELER}/passport-1.bin`,
          expires_at: "2027-01-01T00:00:00.000Z",
        },
      ],
      consents: [{ id: "c1", subject_id: USER, purpose: "datos_sensibles", granted: true }],
    });
    memory.storage.set(`traveler/${TRAVELER}/passport-1.bin`, Buffer.from("cipher"));

    const result = await cryptoShredAccount(asAdminClient(memory) as never, USER);
    expect(result.cryptoShredded).toBe(true);
    expect(result.authDeleted).toBe(false);
    expect(result.authDisabled).toBe(true);
    expect(memory.tables.travelers[0]?.dek_wrapped).toBeNull();
    expect(memory.tables.travelers[0]?.deleted_at).toBeTruthy();
    expect(memory.tables.vault_documents).toHaveLength(0);
    expect(memory.storage.size).toBe(0);
    expect(memory.tables.consent_logs).toHaveLength(1);
    expect(memory.tables.profiles[0]?.email).toBeNull();
    expect(() => decryptWithDek(cipher, dek)).not.toThrow();
    expect(memory.tables.travelers[0]?.dek_wrapped).toBeNull();
    await expect(provider.unwrapDek(wrapped.wrapped, { travelerId: TRAVELER })).resolves.toBeInstanceOf(Buffer);
    const shredded = memory.tables.travelers[0]?.dek_wrapped;
    expect(shredded).toBeNull();
    expect(() => {
      if (!memory.tables.travelers[0]?.dek_wrapped) {
        throw new Error("Traveler DEK is missing");
      }
      decryptWithDek(parseCipher(serializeCipher(cipher)), dek);
    }).toThrow(/DEK is missing/);
  });

  it("fails account deletion when storage or document cleanup errors", async () => {
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    const memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: true,
          deleted_at: null,
        },
      ],
      documents: [
        {
          id: "d1",
          traveler_id: TRAVELER,
          kind: "passport_image",
          ciphertext: null,
          storage_path: `traveler/${TRAVELER}/passport-1.bin`,
          expires_at: "2027-01-01T00:00:00.000Z",
        },
      ],
      failOn: [{ storage: "remove" }],
    });
    memory.storage.set(`traveler/${TRAVELER}/passport-1.bin`, Buffer.from("cipher"));

    await expect(cryptoShredAccount(asAdminClient(memory) as never, USER)).rejects.toThrow(
      /storage_delete_failed/,
    );
    expect(memory.tables.travelers[0]?.dek_wrapped).toBe(wrapped.wrapped);
    expect(memory.tables.vault_documents).toHaveLength(1);
    expect(memory.storage.size).toBe(1);
  });

  it("fails account deletion when crypto-shredding the traveler DEK errors", async () => {
    const provider = createEnvKeyProvider();
    const dek = generateDek();
    const wrapped = await provider.wrapDek(dek, { travelerId: TRAVELER });
    const memory = createMemoryAdmin({
      profiles: [{ id: USER, email: "ana@example.com" }],
      travelers: [
        {
          id: TRAVELER,
          owner_id: USER,
          dek_wrapped: wrapped.wrapped,
          dek_provider: "env",
          dek_version: 1,
          keep_vault: true,
          deleted_at: null,
        },
      ],
      failOn: [{ table: "travelers", op: "update" }],
    });

    await expect(cryptoShredAccount(asAdminClient(memory) as never, USER)).rejects.toThrow(
      /crypto_shred_failed/,
    );
    expect(memory.tables.travelers[0]?.dek_wrapped).toBe(wrapped.wrapped);
  });
});

describe("vault retention", () => {
  it("deletes passport images 30 days after the interview and expired docs unless keep_vault is set", async () => {
    const now = new Date("2026-12-18T00:00:00.000Z");
    const memory = createMemoryAdmin({
      travelers: [
        { id: TRAVELER, owner_id: USER, keep_vault: false },
        { id: OTHER_TRAVELER, owner_id: OTHER, keep_vault: true },
      ],
      documents: [
        {
          id: "img-old",
          traveler_id: TRAVELER,
          kind: "passport_image",
          storage_path: "traveler/a/passport.bin",
          expires_at: "2027-06-01T00:00:00.000Z",
        },
        {
          id: "fields-expired",
          traveler_id: TRAVELER,
          kind: "passport_fields",
          storage_path: null,
          expires_at: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "kept",
          traveler_id: OTHER_TRAVELER,
          kind: "passport_fields",
          storage_path: null,
          expires_at: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "fresh",
          traveler_id: TRAVELER,
          kind: "mrz",
          storage_path: null,
          expires_at: "2027-06-01T00:00:00.000Z",
        },
      ],
      applications: [
        {
          id: "app-1",
          traveler_id: TRAVELER,
          interview_reported_at: "2026-11-01T00:00:00.000Z",
        },
      ],
    });
    memory.storage.set("traveler/a/passport.bin", Buffer.from("x"));

    const result = await runVaultRetention(asAdminClient(memory) as never, now);
    const ids = memory.tables.vault_documents.map((row) => row.id);
    expect(ids).toContain("kept");
    expect(ids).toContain("fresh");
    expect(ids).not.toContain("img-old");
    expect(ids).not.toContain("fields-expired");
    expect(result.deleted).toBe(2);
    expect(result.skippedKeepVault).toBe(1);
    expect(memory.storage.size).toBe(0);
  });
});
