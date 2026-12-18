import { z } from "zod";

export const ceacMetaSchema = z.object({
  applicationId: z
    .string()
    .trim()
    .min(8)
    .max(20)
    .regex(/^[A-Za-z0-9]+$/, "Application ID must be alphanumeric"),
  securityQuestion: z.string().trim().min(3).max(200),
  securityAnswer: z.string().trim().min(1).max(200),
});

export type CeacMeta = z.infer<typeof ceacMetaSchema>;

export function parseCeacMeta(input: unknown) {
  const parsed = ceacMetaSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Cuerpo inválido" };
  return { ok: true as const, meta: parsed.data };
}

export function maskApplicationId(applicationId: string): string {
  const trimmed = applicationId.trim().toUpperCase();
  if (trimmed.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function maskSecret(value: string): string {
  if (!value) return "";
  return "••••••••";
}
