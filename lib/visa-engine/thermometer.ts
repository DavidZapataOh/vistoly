import schemaJson from "./schemas/us-b1b2.co.json";
import { evaluateRules, visibleCards } from "./rules";
import {
  AXES,
  type Answers,
  type Axis,
  type AxisResult,
  type AxisWord,
  type CoherenceFlag,
  type ThermometerResult,
  type VisaSchema,
} from "./types";

export const US_B1B2_CO_SCHEMA = schemaJson as VisaSchema;

const FORBIDDEN_OUTPUT = /%|aprobaci[oó]n|probabilidad de aprobaci[oó]n/i;

function wordFromScore(score: number, openRed: number): AxisWord {
  if (openRed > 0) return "Revisar";
  if (score >= 70) return "Sólido";
  if (score >= 40) return "Mejorable";
  return "Revisar";
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, n));
}

function answered(answers: Answers, key: string): boolean {
  const value = answers[key];
  return value !== null && value !== undefined && value !== "";
}

function scoreArraigo(answers: Answers): { score: number; drivers: string[] } {
  let earned = 0;
  let possible = 0;
  const drivers: string[] = [];

  possible += 40;
  if (answers.employment === "empleado" || answers.employment === "independiente" || answers.employment === "negocio") {
    earned += 40;
    drivers.push("Tienes una actividad laboral o un negocio en Colombia.");
  } else if (answers.employment === "estudiante") {
    earned += 28;
    drivers.push("Estudias en Colombia; el arraigo depende de terminar y volver.");
  } else if (answered(answers, "employment")) {
    drivers.push("Hoy no hay un vínculo laboral claro que te haga volver.");
  } else {
    drivers.push("Falta contar a qué te dedicas en Colombia.");
  }

  possible += 30;
  if (answers.tenure === "mas_3") {
    earned += 30;
    drivers.push("Llevas más de 3 años en esa actividad.");
  } else if (answers.tenure === "1_a_3") {
    earned += 22;
    drivers.push("Llevas entre 1 y 3 años en esa actividad.");
  } else if (answers.tenure === "menos_1") {
    earned += 10;
    drivers.push("Tu actividad actual es reciente.");
  } else if (answers.employment === "estudiante" || answers.employment === "hogar") {
    earned += 12;
  }

  possible += 30;
  if (answers.ties_home && answers.ties_home !== "nada_claro") {
    earned += 30;
    drivers.push("Hay algo concreto que te espera de vuelta en Colombia.");
  } else if (answers.ties_home === "nada_claro") {
    drivers.push("No queda claro qué te hace volver.");
  } else {
    drivers.push("Falta decir qué te espera de vuelta en Colombia.");
  }

  return { score: possible === 0 ? 0 : Math.round((earned / possible) * 100), drivers };
}

function scoreFinanzas(answers: Answers): { score: number; drivers: string[] } {
  let earned = 0;
  let possible = 0;
  const drivers: string[] = [];

  possible += 50;
  if (answers.income_band === "muy_alto" || answers.income_band === "alto") {
    earned += 50;
    drivers.push("El rango de ingresos cubre un viaje de este tipo.");
  } else if (answers.income_band === "medio") {
    earned += 35;
    drivers.push("El ingreso es medio; conviene que el viaje quepa en ese rango.");
  } else if (answers.income_band === "bajo") {
    earned += 12;
    drivers.push("El ingreso declarado es bajo frente a un viaje internacional.");
  } else {
    drivers.push("Falta el rango de ingresos.");
  }

  possible += 50;
  if (answers.trip_payer === "Yo" || answers.trip_payer === "Mi empresa") {
    earned += 50;
    drivers.push("Queda claro quién paga el viaje.");
  } else if (answers.trip_payer === "Un familiar") {
    earned += 32;
    drivers.push("Paga un familiar; hay que poder explicar el vínculo.");
  } else if (answers.trip_payer === "Otra persona") {
    earned += 15;
    drivers.push("Paga otra persona; el cónsul va a preguntar quién es.");
  } else if (!visiblePayer(answers)) {
    earned += 40;
    drivers.push("El pagador se confirma en el expediente si esta tarjeta no aplica.");
  } else {
    drivers.push("Falta decir quién paga el viaje.");
  }

  return { score: Math.round((earned / possible) * 100), drivers };
}

function visiblePayer(answers: Answers): boolean {
  const purpose = answers.trip_purpose;
  return purpose === "turismo" || purpose === "familia" || purpose === "compras";
}

function scoreCoherencia(answers: Answers, flags: CoherenceFlag[]): { score: number; drivers: string[] } {
  const drivers: string[] = [];
  let score = 100;
  if (!answered(answers, "visa_history") || !answered(answers, "prior_travel") || !answered(answers, "trip_purpose")) {
    score -= 20;
    drivers.push("Faltan respuestas de historial o de motivo para cruzar la historia.");
  } else {
    drivers.push("El motivo, el historial de visa y los viajes previos se pueden cruzar.");
  }

  const open = flags.filter((flag) => flag.resolvedAt === null);
  for (const flag of open) {
    score -= flag.severity === "roja" ? 25 : 10;
  }
  if (open.length === 0) {
    drivers.push("No hay contradicciones abiertas entre las respuestas.");
  } else {
    drivers.push("Hay respuestas que no cuadran entre sí.");
  }
  return { score: clamp(score), drivers };
}

function scorePlan(answers: Answers): { score: number; drivers: string[] } {
  let earned = 0;
  let possible = 0;
  const drivers: string[] = [];
  const days = Number(answers.trip_days);

  possible += 35;
  if (answered(answers, "trip_purpose")) {
    earned += 35;
    drivers.push("El motivo del viaje está dicho.");
  } else {
    drivers.push("Falta el motivo del viaje.");
  }

  possible += 35;
  if (Number.isFinite(days) && days > 0 && days <= 30) {
    earned += 35;
    drivers.push("La duración es concreta y cabe en un viaje corto.");
  } else if (Number.isFinite(days) && days > 30 && days <= 60) {
    earned += 18;
    drivers.push("La duración es larga; hay que poder explicarla.");
  } else if (Number.isFinite(days) && days > 60) {
    earned += 8;
    drivers.push("La duración es muy larga para este tipo de visa.");
  } else {
    drivers.push("Falta la duración del viaje.");
  }

  possible += 30;
  if (answers.lodging && answers.lodging !== "aun_no") {
    earned += 30;
    drivers.push("El hospedaje está definido.");
  } else if (answers.lodging === "aun_no") {
    earned += 8;
    drivers.push("Todavía no hay hospedaje definido.");
  } else {
    drivers.push("Falta el hospedaje.");
  }

  return { score: Math.round((earned / possible) * 100), drivers };
}

function axisResult(axis: Axis, answers: Answers, flags: CoherenceFlag[]): AxisResult {
  const openRed = flags.filter((flag) => flag.axis === axis && flag.severity === "roja" && flag.resolvedAt === null).length;
  const scored =
    axis === "arraigo"
      ? scoreArraigo(answers)
      : axis === "finanzas"
        ? scoreFinanzas(answers)
        : axis === "coherencia"
          ? scoreCoherencia(answers, flags)
          : scorePlan(answers);

  let score = scored.score;
  const axisFlags = flags.filter((flag) => flag.axis === axis && flag.resolvedAt === null);
  if (axis !== "coherencia") {
    for (const flag of axisFlags) {
      score -= flag.severity === "roja" ? 25 : 10;
    }
  }

  return {
    word: wordFromScore(clamp(score), openRed),
    drivers: scored.drivers,
  };
}

export function evaluateThermometer(
  answers: Answers,
  schema: VisaSchema = US_B1B2_CO_SCHEMA,
): ThermometerResult {
  const flags = evaluateRules(schema, answers);
  const axes = {} as Record<Axis, AxisResult>;
  for (const axis of AXES) {
    axes[axis] = axisResult(axis, answers, flags);
  }
  const result: ThermometerResult = { axes, flags };
  assertLegalOutput(result);
  return result;
}

export function cardsForAnswers(answers: Answers, schema: VisaSchema = US_B1B2_CO_SCHEMA) {
  return visibleCards(schema, answers);
}

export function assertLegalOutput(value: unknown): void {
  const serialized = JSON.stringify(value);
  if (FORBIDDEN_OUTPUT.test(serialized)) {
    throw new Error("La salida del motor viola la restricción legal de lenguaje");
  }
}
