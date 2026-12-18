import { afterEach, describe, expect, it, vi } from "vitest";
import { loadNineFamCorpus } from "@/lib/visa-engine/ai-review/corpus";
import { reviewDs160WithAi } from "@/lib/visa-engine/ai-review/review";
import {
  THERMOMETER_WORDS,
  thermometerWordsUntouched,
  validateAiFlags,
} from "@/lib/visa-engine/ai-review/validate";

const VALID_CITATION =
  "If an applicant for a B-1/B-2 visa fails to meet one or more of the above criteria, you must refuse the applicant under INA 214(b).";

describe("U17 AI consistency review", () => {
  afterEach(() => {
    delete process.env.AI_GATEWAY_API_KEY;
    vi.unstubAllGlobals();
  });

  it("discards an AI flag without a citation", () => {
    const corpus = loadNineFamCorpus();
    const kept = validateAiFlags(
      [{ ruleId: "no_cite", severity: "roja", citation: null, titleEs: "Sin cita" }],
      corpus,
    );
    expect(kept).toEqual([]);
  });

  it("discards a fabricated citation that is not in the corpus", () => {
    const corpus = loadNineFamCorpus();
    const kept = validateAiFlags(
      [
        {
          ruleId: "fake",
          severity: "roja",
          citation: "The applicant is 87% likely to be approved for a B1/B2 visa.",
          titleEs: "Cita inventada",
        },
      ],
      corpus,
    );
    expect(kept).toEqual([]);
  });

  it("keeps a valid verbatim 9 FAM citation", () => {
    const corpus = loadNineFamCorpus();
    expect(corpus.includes(VALID_CITATION)).toBe(true);
    const kept = validateAiFlags(
      [
        {
          ruleId: "ties",
          severity: "ambar",
          axis: "arraigo",
          citation: VALID_CITATION,
          titleEs: "Arraigo por aclarar",
          detailEs: "El expediente no deja claro el retorno.",
          chapter: "trabajo-estudios",
        },
      ],
      corpus,
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]?.citation).toBe(VALID_CITATION);
    expect(kept[0]?.source).toBe("ia");
  });

  it("never mutates Thermometer words", () => {
    const before = { arraigo: "Sólido", finanzas: "Mejorable", coherencia: "Revisar", plan_viaje: "Sólido" };
    const after = { ...before };
    expect(thermometerWordsUntouched(before, after)).toBe(true);
    expect(THERMOMETER_WORDS).toContain("Sólido");
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  });

  it("falls back to rules only when the provider fails", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    const fetchImpl = vi.fn(async () => {
      throw new Error("gateway_timeout");
    }) as unknown as typeof fetch;

    const result = await reviewDs160WithAi({
      ds160: { tripPurpose: "tourism", payer: "self" },
      fetchImpl,
    });
    expect(result.aiStatus).toBe("fallback_rules_only");
    expect(result.flags).toEqual([]);
  });

  it("skips the provider when AI_GATEWAY_API_KEY is unset", async () => {
    delete process.env.AI_GATEWAY_API_KEY;
    const result = await reviewDs160WithAi({ ds160: { tripPurpose: "tourism" } });
    expect(result.aiStatus).toBe("skipped");
    expect(result.flags).toEqual([]);
  });
});
