import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import type { ScanAnswers } from "@/lib/visa-engine/types";

export type PracticeCard = {
  id: string;
  promptEs: string;
  whyEs: string;
  cueEs: string;
  expectedFacts: string[];
};

const PURPOSE_ES: Record<string, string> = {
  tourism: "turismo o vacaciones",
  family: "visitar familia o amigos",
  business: "negocios, feria o evento",
  shopping_med: "compras o consulta médica",
};

const PAYER_ES: Record<string, string> = {
  self: "tú mismo pagas el viaje",
  family_co: "un familiar en Colombia paga el viaje",
  employer: "tu empleador paga el viaje",
  company: "otra empresa paga el viaje",
  host_us: "un anfitrión en Estados Unidos paga el viaje",
};

const OCCUPATION_ES: Record<string, string> = {
  employed: "empleado con contrato",
  freelance: "independiente",
  business: "negocio propio",
  student_other: "estudiante, pensionado u otra ocupación",
};

function asText(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value.trim();
  return "";
}

function purposeLabel(answers: Ds160Answers, scanner?: ScanAnswers | null): string {
  const raw = asText(answers.tripPurpose) || scanner?.purpose || "";
  return PURPOSE_ES[raw] ?? (raw || "el motivo declarado en tu DS-160");
}

function stayDays(answers: Ds160Answers, scanner?: ScanAnswers | null): string {
  const days = asText(answers.stayLengthDays) || (scanner?.durationDays != null ? String(scanner.durationDays) : "");
  return days;
}

function payerLabel(answers: Ds160Answers, scanner?: ScanAnswers | null): string {
  const raw = asText(answers.payer) || scanner?.funding || "";
  return PAYER_ES[raw] ?? (raw || "quién paga según tu DS-160");
}

function occupationLabel(answers: Ds160Answers, scanner?: ScanAnswers | null): string {
  const raw = asText(answers.occupation) || scanner?.occupation || "";
  return OCCUPATION_ES[raw] ?? (raw || "tu ocupación en Colombia");
}

function yesNo(value: unknown): boolean | null {
  if (value === "yes" || value === true) return true;
  if (value === "no" || value === false) return false;
  return null;
}

export function hasPracticeFacts(answers: Ds160Answers | null | undefined): boolean {
  if (!answers) return false;
  return Boolean(
    asText(answers.tripPurpose) ||
      asText(answers.stayLengthDays) ||
      asText(answers.payer) ||
      asText(answers.occupation) ||
      asText(answers.surnames),
  );
}

export function buildDeterministicPracticeCards(
  answers: Ds160Answers,
  scanner?: ScanAnswers | null,
): PracticeCard[] {
  const purpose = purposeLabel(answers, scanner);
  const days = stayDays(answers, scanner);
  const payer = payerLabel(answers, scanner);
  const occupation = occupationLabel(answers, scanner);
  const employer = asText(answers.employerName);
  const jobTitle = asText(answers.jobTitle);
  const city = asText(answers.homeCity);
  const traveling = yesNo(answers.travelingWithOthers);
  const companion = asText(answers.companionName);
  const beenToUs = yesNo(answers.beenToUs);
  const refused = yesNo(answers.visaRefused) || scanner?.visaHistory === "refused";
  const arrival = asText(answers.arrivalDate);
  const plans = asText(answers.specificPlans);

  const cards: PracticeCard[] = [
    {
      id: "purpose",
      promptEs: "¿Cuál es el motivo principal de tu viaje a Estados Unidos?",
      whyEs: "El cónsul compara esta respuesta con el motivo que quedó en tu DS-160.",
      cueEs: `En tu DS-160 el motivo es ${purpose}.`,
      expectedFacts: [purpose, asText(answers.tripPurpose)].filter(Boolean),
    },
    {
      id: "stay",
      promptEs: "¿Cuántos días planeas quedarte y cuándo regresas a Colombia?",
      whyEs: "La duración del viaje tiene que coincidir con las fechas del formulario.",
      cueEs: days
        ? `Declaraste ${days} días${arrival ? ` a partir del ${arrival}` : ""}.`
        : "Usa la misma duración y fecha de regreso que pusiste en el DS-160.",
      expectedFacts: [days, arrival].filter(Boolean),
    },
    {
      id: "payer",
      promptEs: "¿Quién paga este viaje?",
      whyEs: "El pago tiene que cuadrar con tus ingresos y con lo que declaraste.",
      cueEs: `En tu DS-160: ${payer}.`,
      expectedFacts: [payer, asText(answers.payer)].filter(Boolean),
    },
    {
      id: "job",
      promptEs: "¿A qué te dedicas en Colombia y qué te espera al regresar?",
      whyEs: "Buscan lazos concretos: trabajo, estudios o negocio en Colombia.",
      cueEs: [
        `Ocupación: ${occupation}.`,
        jobTitle ? `${{ business: "Tu negocio es de", freelance: "Trabajas de" }[String(answers.workStatus)] ?? "Cargo"}: ${jobTitle}.` : "",
        employer ? `Empleador o negocio: ${employer}.` : "",
        city ? `Vives en ${city}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      expectedFacts: [occupation, jobTitle, employer, city].filter(Boolean),
    },
    {
      id: "companions",
      promptEs: "¿Viajas solo o con alguien más?",
      whyEs: "Los acompañantes del DS-160 tienen que coincidir con lo que cuentas.",
      cueEs:
        traveling === true
          ? companion
            ? `Declaraste que viajas con ${companion}.`
            : "Declaraste que viajas acompañado."
          : traveling === false
            ? "Declaraste que viajas solo."
            : "Responde igual que en la sección de acompañantes.",
      expectedFacts: [traveling === true ? "acompañado" : traveling === false ? "solo" : "", companion].filter(Boolean),
    },
    {
      id: "history",
      promptEs: refused
        ? "¿Qué cambió en tu situación desde la solicitud anterior?"
        : "¿Has viajado antes a Estados Unidos o te han negado una visa?",
      whyEs: "El historial de viajes y negaciones tiene que ser el mismo del formulario.",
      cueEs: refused
        ? "En tu DS-160 consta una visa negada. Explica qué es distinto hoy, sin cambiar fechas ni cargos."
        : beenToUs === true
          ? "Declaraste un viaje anterior a Estados Unidos."
          : beenToUs === false
            ? "Declaraste que no has estado en Estados Unidos."
            : "Usa el mismo historial que quedó en viajes anteriores.",
      expectedFacts: [
        refused ? "negada" : "",
        beenToUs === true ? "viaje anterior" : beenToUs === false ? "no he estado" : "",
      ].filter(Boolean),
    },
  ];

  if (plans) {
    cards.splice(2, 0, {
      id: "plans",
      promptEs: "¿Qué planes concretos tienes durante el viaje?",
      whyEs: "Un plan vago suele generar dudas; el cónsul cruza esto con el motivo del viaje.",
      cueEs: `Tus planes en el DS-160: ${plans}.`,
      expectedFacts: [plans],
    });
  }

  return cards;
}

const DEFAULT_MODEL = "anthropic/claude-sonnet-4.5";
const PHRASE_TIMEOUT_MS = 8_000;

function gatewayConfigured(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim());
}

export async function enhancePracticeCards(
  cards: PracticeCard[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ cards: PracticeCard[]; aiStatus: "ok" | "skipped" | "fallback" }> {
  if (!gatewayConfigured()) return { cards, aiStatus: "skipped" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PHRASE_TIMEOUT_MS);
  try {
    const response = await fetchImpl("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY!.trim()}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: process.env.AI_REVIEW_MODEL?.trim() || DEFAULT_MODEL,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "Rewrite consular interview practice questions in clear Spanish. Return JSON only: {\"cards\":[{\"id\":\"...\",\"promptEs\":\"...\"}]}. Keep every id. Do not add percentages, approval odds, or promises. Do not invent facts.",
          },
          {
            role: "user",
            content: JSON.stringify({
              cards: cards.map((card) => ({ id: card.id, promptEs: card.promptEs, cueEs: card.cueEs })),
            }),
          },
        ],
      }),
    });
    if (!response.ok) return { cards, aiStatus: "fallback" };
    const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const text = payload.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(text.replace(/```(?:json)?/g, "").replace(/```/g, "").trim()) as {
      cards?: Array<{ id?: string; promptEs?: string }>;
    };
    const byId = new Map((parsed.cards ?? []).map((card) => [card.id, card.promptEs]));
    const next = cards.map((card) => {
      const prompt = byId.get(card.id);
      if (typeof prompt === "string" && prompt.trim() && !/\d+\s*%/.test(prompt)) {
        return { ...card, promptEs: prompt.trim() };
      }
      return card;
    });
    return { cards: next, aiStatus: "ok" };
  } catch {
    return { cards, aiStatus: "fallback" };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildPracticeCards(
  answers: Ds160Answers,
  scanner?: ScanAnswers | null,
  fetchImpl?: typeof fetch,
): Promise<{ cards: PracticeCard[]; aiStatus: "ok" | "skipped" | "fallback" }> {
  const deterministic = buildDeterministicPracticeCards(answers, scanner);
  return enhancePracticeCards(deterministic, fetchImpl);
}
