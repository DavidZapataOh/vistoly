import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import type { ScanAnswers } from "@/lib/visa-engine/types";
import { buildDeterministicPracticeCards, type PracticeCard } from "./questions";

export type PracticeVerdict = "Clara" | "Genera dudas";

export type PracticeEvaluation = {
  verdict: PracticeVerdict;
  reasonEs: string;
  tipEs: string;
};

const APPROVAL_PROMISE = /\d+\s*%|aprobaci[oó]n|garantiz/i;

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function includesFact(answer: string, fact: string): boolean {
  const haystack = normalize(answer);
  const needle = normalize(fact);
  if (!needle) return false;
  if (haystack.includes(needle)) return true;
  const tokens = needle.split(" ").filter((token) => token.length >= 3);
  if (tokens.length === 0) return haystack.includes(needle);
  const hits = tokens.filter((token) => haystack.includes(token)).length;
  return hits >= Math.min(2, tokens.length) || (tokens.length === 1 && hits === 1);
}

function contradiction(card: PracticeCard, answer: string, answers: Ds160Answers): string | null {
  const text = normalize(answer);
  if (card.id === "stay") {
    const days = typeof answers.stayLengthDays === "number" ? answers.stayLengthDays : Number(answers.stayLengthDays);
    const mentioned = [...answer.matchAll(/(\d{1,3})\s*(dias|días)?/gi)].map((match) => Number(match[1]));
    if (Number.isFinite(days) && mentioned.some((value) => value !== days && value > 0 && value < 400)) {
      return `Tu DS-160 dice ${days} días y esta respuesta menciona otra duración.`;
    }
  }
  if (card.id === "companions") {
    const traveling = answers.travelingWithOthers === "yes" || answers.travelingWithOthers === true;
    const solo = answers.travelingWithOthers === "no" || answers.travelingWithOthers === false;
    if (solo && /(con mi|acompanad|esposa|esposo|hijo|familia|amigo)/.test(text) && !/\bsolo\b/.test(text)) {
      return "En tu DS-160 viajas solo y esta respuesta menciona acompañantes.";
    }
    if (traveling && /\bsolo\b/.test(text) && !/(acompan|con )/.test(text)) {
      return "En tu DS-160 viajas acompañado y esta respuesta dice que vas solo.";
    }
  }
  if (card.id === "payer") {
    if ((answers.payer === "self" || answers.payer === "yo") && /(anfitrion|empresa paga|mi jefe paga)/.test(text)) {
      return "En tu DS-160 tú pagas el viaje y esta respuesta nombra a otra persona.";
    }
    if (answers.payer === "host_us" && /(yo pago|pago yo|con mis ahorros)/.test(text) && !/anfitrion|familiar alla/.test(text)) {
      return "En tu DS-160 un anfitrión paga el viaje y esta respuesta dice que pagas tú.";
    }
  }
  if (card.id === "purpose") {
    if (answers.tripPurpose === "tourism" && /(a trabajar|me quedo a vivir|buscar empleo)/.test(text)) {
      return "El motivo del DS-160 es turismo y esta respuesta habla de trabajo o de quedarte.";
    }
    if (answers.tripPurpose === "business" && /(solo vacaciones|paseo familiar)/.test(text) && !/negocio|reunion|feria/.test(text)) {
      return "El motivo del DS-160 es negocios y esta respuesta describe otro tipo de viaje.";
    }
  }
  if (card.id === "history") {
    const refused = answers.visaRefused === "yes" || answers.visaRefused === true;
    if (refused && /(nunca me han negado|primera vez|no me han negado)/.test(text)) {
      return "Tu DS-160 registra una visa negada y esta respuesta lo niega.";
    }
  }
  return null;
}

function sanitizeCopy(value: string): string {
  if (APPROVAL_PROMISE.test(value)) {
    return "Responde con los mismos datos de tu DS-160, en una o dos frases.";
  }
  return value;
}

export function evaluatePracticeAnswer(input: {
  questionId: string;
  answer: string;
  answers: Ds160Answers;
  scanner?: ScanAnswers | null;
}): PracticeEvaluation {
  const cards = buildDeterministicPracticeCards(input.answers, input.scanner);
  const card = cards.find((item) => item.id === input.questionId) ?? cards[0];
  const answer = input.answer.trim();

  if (!answer) {
    return {
      verdict: "Genera dudas",
      reasonEs: "La respuesta está vacía. El cónsul necesita un dato concreto de tu DS-160.",
      tipEs: sanitizeCopy(card.cueEs),
    };
  }

  const clash = contradiction(card, answer, input.answers);
  if (clash) {
    return {
      verdict: "Genera dudas",
      reasonEs: clash,
      tipEs: sanitizeCopy(`Vuelve a ${card.cueEs.charAt(0).toLowerCase()}${card.cueEs.slice(1)}`),
    };
  }

  const words = answer.split(/\s+/).filter(Boolean);
  if (words.length > 80) {
    return {
      verdict: "Genera dudas",
      reasonEs: "La respuesta es demasiado larga. En ventanilla conviene una o dos frases directas.",
      tipEs: sanitizeCopy(card.cueEs),
    };
  }

  const matched = card.expectedFacts.some((fact) => includesFact(answer, fact));
  if (card.expectedFacts.length > 0 && !matched && words.length < 4) {
    return {
      verdict: "Genera dudas",
      reasonEs: "La respuesta es demasiado corta y no retoma el dato que ya está en tu DS-160.",
      tipEs: sanitizeCopy(card.cueEs),
    };
  }

  if (card.expectedFacts.length > 0 && !matched) {
    return {
      verdict: "Genera dudas",
      reasonEs: "No se reconoce el dato de tu DS-160. Conviene repetir el mismo motivo, plazo o responsable.",
      tipEs: sanitizeCopy(card.cueEs),
    };
  }

  return {
    verdict: "Clara",
    reasonEs: "La respuesta es directa y coincide con lo que ya declaraste en tu DS-160.",
    tipEs: "Mantén el mismo dato, sin agregar planes que no estén en el formulario.",
  };
}

export function evaluationHasBannedCopy(evaluation: PracticeEvaluation): boolean {
  const blob = `${evaluation.verdict} ${evaluation.reasonEs} ${evaluation.tipEs}`;
  return APPROVAL_PROMISE.test(blob);
}
