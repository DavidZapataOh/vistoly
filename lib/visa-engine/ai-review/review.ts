import type { ScanAnswers } from "@/lib/visa-engine/types";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { loadNineFamCorpus } from "./corpus";
import { validateAiFlags, type ValidatedAiFlag } from "./validate";

export type AiReviewStatus = "ok" | "skipped" | "fallback_rules_only";

export interface AiReviewResult {
  aiStatus: AiReviewStatus;
  flags: ValidatedAiFlag[];
}

const IDENTIFIER_FIELDS = new Set([
  "surnames",
  "givenNames",
  "fullNameNative",
  "nationalId",
  "translationsEn",
  "otherPassportNumber",
  "usSsn",
  "usTaxId",
  "passportNumber",
  "email",
  "primaryPhone",
  "otherPhones",
  "otherEmails",
  "socialInstagram",
  "socialFacebook",
  "socialTikTok",
  "socialX",
  "socialOther",
  "homeStreet",
  "mailingStreet",
  "usStreet",
  "usContactName",
  "usContactSurnames",
  "usContactStreet",
  "usContactPhone",
  "usContactEmail",
  "fatherSurnames",
  "fatherGivenNames",
  "motherSurnames",
  "motherGivenNames",
  "spouseSurnames",
  "spouseGivenNames",
  "spouseAddress",
  "formerSpouseSurnames",
  "formerSpouseGivenNames",
  "otherFormerSpouses",
  "relativeName",
  "relativeSurnames",
  "otherImmediateRelatives",
  "companionName",
  "companionSurnames",
  "payerName",
  "payerSurnames",
  "payerCompanyRelationship",
  "payerPhone",
  "payerEmail",
  "payerAddress",
  "stayName",
  "staySurnames",
  "otherCompanions",
  "groupName",
  "usDriverLicenseNumber",
  "employerName",
  "employerStreet",
  "employerPhone",
  "previousEmployer",
  "previousEmployerStreet",
  "previousEmployerPhone",
  "previousSupervisor",
  "previousSupervisorSurnames",
  "otherPreviousJobs",
  "schoolName",
  "schoolStreet",
  "otherSchools",
  "visaNumber",
  "otherNames",
  "lostPassportNumber",
  "organizationNames",
  "clanName",
]);

const DEFAULT_MODEL = "anthropic/claude-sonnet-4.5";
const REVIEW_TIMEOUT_MS = 12_000;

export function minimizeDs160ForAi(answers: Ds160Answers): Record<string, string | number | boolean> {
  const minimized: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(answers)) {
    if (value === null || value === undefined) continue;
    // Explanations tell private stories in free text: health, arrests, immigration.
    if (IDENTIFIER_FIELDS.has(key) || key.endsWith("Explain")) {
      minimized[key] = typeof value === "string" && value.trim() ? "[redacted]" : "";
      continue;
    }
    minimized[key] = value;
  }
  return minimized;
}

function gatewayConfigured(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim());
}

export function reviewModel(): string {
  return process.env.AI_REVIEW_MODEL?.trim() || DEFAULT_MODEL;
}

function extractJsonPayload(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(raw.slice(start, end + 1));
    }
    throw new Error("ai_json_parse_failed");
  }
}

export async function reviewDs160WithAi(input: {
  ds160: Ds160Answers;
  scanner?: ScanAnswers | null;
  fetchImpl?: typeof fetch;
}): Promise<AiReviewResult> {
  if (!gatewayConfigured()) {
    return { aiStatus: "skipped", flags: [] };
  }

  const corpus = loadNineFamCorpus();
  const fetchImpl = input.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REVIEW_TIMEOUT_MS);

  try {
    const response = await fetchImpl("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY!.trim()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: reviewModel(),
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "You review DS-160 consistency for a Colombian B1/B2 applicant. Return JSON only: {\"flags\":[{\"ruleId\":\"...\",\"severity\":\"roja\"|\"ambar\",\"axis\":\"arraigo\"|\"finanzas\"|\"coherencia\"|\"plan_viaje\",\"citation\":\"verbatim excerpt from the corpus\",\"titleEs\":\"...\",\"detailEs\":\"...\",\"chapter\":\"...\"}]}. Every flag MUST include a citation that is an exact substring of the provided corpus. Do not invent citations. Do not mention approval odds or percentages. Do not change thermometer labels.",
          },
          {
            role: "user",
            content: JSON.stringify({
              corpus,
              ds160: minimizeDs160ForAi(input.ds160),
              scanner: input.scanner ?? {},
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      return { aiStatus: "fallback_rules_only", flags: [] };
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = payload.choices?.[0]?.message?.content ?? "";
    const parsed = extractJsonPayload(text) as { flags?: unknown };
    return {
      aiStatus: "ok",
      flags: validateAiFlags(parsed.flags ?? parsed, corpus),
    };
  } catch {
    return { aiStatus: "fallback_rules_only", flags: [] };
  } finally {
    clearTimeout(timer);
  }
}
