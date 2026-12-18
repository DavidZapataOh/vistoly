import { z } from "zod";

export const passportVaultPayloadSchema = z.object({
  travelerId: z.string().uuid(),
  source: z.enum(["mrz", "manual", "vision"]),
  fields: z.record(z.string(), z.unknown()),
  checksPassed: z.boolean(),
  keepImage: z.boolean().optional(),
});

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
