import { afterEach, describe, expect, it, vi } from "vitest";
import { completeDs160Answers } from "../../helpers/complete-ds160";
import { evaluatePracticeAnswer, evaluationHasBannedCopy } from "@/lib/practice/evaluate";
import { buildDeterministicPracticeCards, buildPracticeCards } from "@/lib/practice/questions";

const answers = completeDs160Answers({
  tripPurpose: "tourism",
  stayLengthDays: 14,
  payer: "self",
  occupation: "employed",
  employerName: "ANDINA SAS",
  jobTitle: "ANALISTA",
  homeCity: "BOGOTA",
  travelingWithOthers: "no",
  visaRefused: "no",
  beenToUs: "no",
});

describe("interview practice", () => {
  afterEach(() => {
    delete process.env.AI_GATEWAY_API_KEY;
    vi.unstubAllGlobals();
  });

  it("builds personalized cards from DS-160 facts", () => {
    const cards = buildDeterministicPracticeCards(answers, { purpose: "tourism", durationDays: 14 });
    expect(cards.length).toBeGreaterThanOrEqual(6);
    expect(cards.some((card) => card.id === "purpose" && card.cueEs.includes("turismo"))).toBe(true);
    expect(cards.some((card) => card.id === "stay" && card.cueEs.includes("14"))).toBe(true);
    expect(cards.some((card) => card.id === "payer")).toBe(true);
    expect(cards.some((card) => card.id === "job" && card.cueEs.includes("ANDINA SAS"))).toBe(true);
    expect(JSON.stringify(cards)).not.toMatch(/\d+\s*%/);
  });

  it("returns Clara for a consistent typed answer", () => {
    const result = evaluatePracticeAnswer({
      questionId: "stay",
      answer: "Voy 14 días por turismo y regreso a Bogotá.",
      answers,
    });
    expect(result.verdict).toBe("Clara");
    expect(evaluationHasBannedCopy(result)).toBe(false);
  });

  it("accepts a partial fact match and flags companion, payer, and purpose contradictions", () => {
    const partial = evaluatePracticeAnswer({
      questionId: "purpose",
      answer: "Viajo por turismo y vacaciones a Estados Unidos.",
      answers,
    });
    expect(partial.verdict).toBe("Clara");

    const accompanied = evaluatePracticeAnswer({
      questionId: "companions",
      answer: "Viajo solo, sin acompañantes.",
      answers: completeDs160Answers({ ...answers, travelingWithOthers: "yes", companionName: "Luis" }),
    });
    expect(accompanied.verdict).toBe("Genera dudas");

    const hostPaid = evaluatePracticeAnswer({
      questionId: "payer",
      answer: "Yo pago el viaje con mis ahorros.",
      answers: completeDs160Answers({ ...answers, payer: "host_us" }),
    });
    expect(hostPaid.reasonEs).toContain("anfitrión");

    const business = evaluatePracticeAnswer({
      questionId: "purpose",
      answer: "Voy de paseo familiar y solo vacaciones.",
      answers: completeDs160Answers({ ...answers, tripPurpose: "business" }),
    });
    expect(business.verdict).toBe("Genera dudas");

    const short = evaluatePracticeAnswer({
      questionId: "purpose",
      answer: "No sé",
      answers,
    });
    expect(short.verdict).toBe("Genera dudas");

    const vague = evaluatePracticeAnswer({
      questionId: "purpose",
      answer: "Quiero conocer lugares nuevos y descansar un poco este año.",
      answers,
    });
    expect(vague.verdict).toBe("Genera dudas");
  });

  it("returns Genera dudas when the answer contradicts the DS-160 stay length", () => {
    const result = evaluatePracticeAnswer({
      questionId: "stay",
      answer: "Me quedo 60 días y después veo.",
      answers,
    });
    expect(result.verdict).toBe("Genera dudas");
    expect(result.reasonEs).toMatch(/14 días/);
    expect(result.verdict === "Clara" || result.verdict === "Genera dudas").toBe(true);
    expect(`${result.verdict} ${result.reasonEs} ${result.tipEs}`).not.toMatch(/\d+\s*%|aprobaci[oó]n/i);
  });

  it("flags empty, contradictory, and overlong interview answers", () => {
    expect(evaluatePracticeAnswer({ questionId: "stay", answer: "   ", answers }).reasonEs).toMatch(/vacía/);
    expect(
      evaluatePracticeAnswer({
        questionId: "companions",
        answer: "Viajo con mi esposa y mi hijo.",
        answers,
      }).reasonEs,
    ).toMatch(/solo/);
    expect(
      evaluatePracticeAnswer({
        questionId: "payer",
        answer: "El anfitrión paga todo el viaje.",
        answers,
      }).reasonEs,
    ).toMatch(/tú pagas/);
    expect(
      evaluatePracticeAnswer({
        questionId: "purpose",
        answer: "Voy a trabajar y buscar empleo.",
        answers,
      }).reasonEs,
    ).toMatch(/turismo/);
    const refused = completeDs160Answers({ ...answers, visaRefused: "yes" });
    expect(
      evaluatePracticeAnswer({
        questionId: "history",
        answer: "Nunca me han negado la visa.",
        answers: refused,
      }).reasonEs,
    ).toMatch(/negada/);
    const long = Array.from({ length: 90 }, () => "turismo").join(" ");
    expect(evaluatePracticeAnswer({ questionId: "purpose", answer: long, answers }).reasonEs).toMatch(/larga/);
  });

  it("rewrites practice prompts when the AI gateway returns usable Spanish", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    const base = buildDeterministicPracticeCards(answers);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    cards: [{ id: "purpose", promptEs: "¿Por qué viajas a Estados Unidos?" }],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    const enhanced = await buildPracticeCards(answers);
    expect(enhanced.aiStatus).toBe("ok");
    expect(enhanced.cards.find((card) => card.id === "purpose")?.promptEs).toBe("¿Por qué viajas a Estados Unidos?");
    expect(enhanced.cards.find((card) => card.id === "stay")?.promptEs).toBe(
      base.find((card) => card.id === "stay")?.promptEs,
    );
  });

  it("falls back to deterministic cards when the AI gateway is unset or fails", async () => {
    delete process.env.AI_GATEWAY_API_KEY;
    const skipped = await buildPracticeCards(answers);
    expect(skipped.aiStatus).toBe("skipped");
    expect(skipped.cards[0]?.promptEs).toBe(buildDeterministicPracticeCards(answers)[0]?.promptEs);

    process.env.AI_GATEWAY_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network");
      }),
    );
    const fallback = await buildPracticeCards(answers);
    expect(fallback.aiStatus).toBe("fallback");
    expect(fallback.cards.map((card) => card.id)).toEqual(skipped.cards.map((card) => card.id));
  });
});
