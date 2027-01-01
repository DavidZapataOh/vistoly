import { z } from "zod";
import { MAX_LIST_LENGTH, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { MAX_ANSWER_LENGTH } from "@/lib/visa-engine/ds160/validate";
import { isUuid } from "@/lib/vault/consent";

const answerValue = z.union([z.string().max(MAX_LIST_LENGTH), z.number(), z.boolean(), z.null()]);

export const answersPayloadSchema = z.object({
  answers: z
    .record(z.string().min(1).max(80), answerValue)
    .refine((answers) =>
      Object.entries(answers).every(([id, value]) => typeof value !== "string" || value.length <= MAX_ANSWER_LENGTH || repeatGroup(id) !== undefined),
    ),
});

export const addMemberSchema = z.object({
  isMinor: z.boolean().optional().default(false),
  guardianTravelerId: z.string().refine((value) => isUuid(value), "Invalid guardian").optional(),
  guardianConsent: z.boolean().optional(),
  givenNames: z.string().trim().max(80).optional(),
  surnames: z.string().trim().max(80).optional(),
});

export function parseAnswersPayload(input: unknown) {
  const parsed = answersPayloadSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Cuerpo inválido" };
  return { ok: true as const, answers: parsed.data.answers };
}

export function parseAddMemberPayload(input: unknown) {
  const parsed = addMemberSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Cuerpo inválido" };
  return { ok: true as const, payload: parsed.data };
}
