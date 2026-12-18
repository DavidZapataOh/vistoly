import { z } from "zod";
import { isUuid } from "@/lib/vault/consent";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().refine((value) => isUuid(value), "Invalid traveler id");

export const passportFieldsSchema = z.object({
  surnames: z.string().trim().min(1).max(80),
  givenNames: z.string().trim().min(1).max(80),
  passportNumber: z.string().trim().min(5).max(12),
  nationality: z.string().trim().min(2).max(40),
  birthDate: isoDate,
  expiryDate: isoDate,
  sex: z.enum(["M", "F", "X", ""]).optional(),
  issuingState: z.string().trim().max(3).optional(),
  personalNumber: z.string().trim().max(20).optional(),
  documentCode: z.string().trim().max(2).optional(),
});

export const passportVaultPayloadSchema = z.object({
  travelerId: uuid.optional(),
  source: z.enum(["mrz", "manual", "vision"]),
  fields: passportFieldsSchema,
  checksPassed: z.boolean(),
  keepImage: z.boolean().optional(),
  mrz: z.string().trim().max(120).optional(),
  imageBase64: z.string().max(8_000_000).optional(),
  imageMimeType: z.string().max(80).optional(),
});

export type PassportFields = z.infer<typeof passportFieldsSchema>;
export type PassportVaultPayload = z.infer<typeof passportVaultPayloadSchema>;

export function parsePassportVaultPayload(input: unknown):
  | { ok: true; payload: PassportVaultPayload }
  | { ok: false; error: string } {
  const parsed = passportVaultPayloadSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Cuerpo inválido" };
  }
  return { ok: true, payload: parsed.data };
}

export const VAULT_RETENTION_DAYS = 180;
export const PASSPORT_IMAGE_AFTER_INTERVIEW_DAYS = 30;
export const DELETE_CONFIRMATION_PHRASE = "ELIMINAR MI CUENTA";

export function vaultExpiryIso(now: Date = new Date()): string {
  return new Date(now.getTime() + VAULT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}
