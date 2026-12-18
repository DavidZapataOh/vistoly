import { durationLabel } from "./duration";
import { isScanComplete, parseScanAnswers } from "./parse-answers";
import type {
  DiagnosticResult,
  InterviewQuestion,
  PillarResult,
  PillarStatus,
  PillarWord,
  ScanAnswers,
  VerdictResult,
} from "./types";

const FORBIDDEN_OUTPUT = /%|aprobaci[oó]n|probabilidad de aprobaci[oó]n/i;

const PURPOSE_LABEL: Record<string, string> = {
  tourism: "Turismo",
  family: "Visita familiar",
  business: "Negocios o evento",
  shopping_med: "Compras / médico",
};

const OCCUPATION_LABEL: Record<string, string> = {
  employed: "Empleado",
  freelance: "Independiente / remoto",
  business: "Negocio propio",
  student_other: "Estudiante / transición",
};

const STATUS_WORD: Record<PillarStatus, PillarWord> = {
  solid: "Sólido",
  clarify: "Por aclarar",
  sensitive: "Punto sensible",
};

function worse(current: PillarStatus, next: PillarStatus): PillarStatus {
  const rank = { solid: 0, clarify: 1, sensitive: 2 } as const;
  return rank[next] > rank[current] ? next : current;
}

function purposeLabel(answers: ScanAnswers): string {
  return PURPOSE_LABEL[answers.purpose ?? ""] ?? "Turismo";
}

function occupationLabel(answers: ScanAnswers): string {
  return OCCUPATION_LABEL[answers.occupation ?? ""] ?? "Independiente";
}

function evaluatePurpose(answers: ScanAnswers): PillarResult {
  const days = answers.durationDays ?? 12;
  let status: PillarStatus = days > 30 ? "clarify" : "solid";
  if (answers.purpose === "business" && answers.occupation === "student_other") {
    status = worse(status, "sensitive");
  } else if (days > 60) {
    status = worse(status, "clarify");
  }

  const text =
    status === "sensitive"
      ? "Un viaje de negocios pide una actividad laboral o comercial clara en Colombia que respalde esas reuniones."
      : days > 30
        ? `Un viaje de ${days} días exige explicar con precisión tu itinerario y por qué necesitas tanto tiempo.`
        : `Tu plan de ${purposeLabel(answers).toLowerCase()} por ${days} días es concreto y fácil de explicar en ventanilla.`;

  return { id: "purpose", name: "Propósito del viaje", status, label: STATUS_WORD[status], text };
}

function evaluateTies(answers: ScanAnswers): PillarResult {
  const ties = answers.ties ?? [];
  const tiesCount = ties.length;
  const freelance = answers.occupation === "freelance";
  const recent = answers.tenure === "lt6m";
  const studentOther = answers.occupation === "student_other";

  let status: PillarStatus = tiesCount >= 2 && !freelance ? "solid" : tiesCount >= 1 ? "clarify" : "sensitive";
  if (freelance && tiesCount >= 1) status = worse(status, "clarify");
  if (studentOther && !ties.includes("studies") && tiesCount < 2) status = worse(status, "clarify");
  if (recent && tiesCount < 2) status = worse(status, tiesCount === 0 ? "sensitive" : "clarify");
  if (tiesCount === 0) status = "sensitive";

  const text = freelance
    ? "Al trabajar como independiente o remoto, el cónsul suele validar que tus clientes, ingresos y vida diaria siguen anclados en Colombia."
    : tiesCount >= 2
      ? "Cuentas con lazos concretos (actividad y entorno en Colombia) que respaldan tu regreso al finalizar el viaje."
      : "Conviene reforzar con claridad qué compromisos fijos te hacen volver a Colombia en la fecha planeada.";

  return { id: "ties", name: "Arraigo en Colombia", status, label: STATUS_WORD[status], text };
}

function evaluateSolvency(answers: ScanAnswers): PillarResult {
  const hostUs = answers.funding === "host_us";
  const employerMismatch = answers.funding === "employer" && answers.occupation === "student_other";
  let status: PillarStatus = hostUs ? "clarify" : "solid";
  if (employerMismatch) status = "sensitive";
  if ((answers.durationDays ?? 12) > 45 && answers.funding === "self" && answers.occupation === "student_other") {
    status = worse(status, "clarify");
  }

  const text = employerMismatch
    ? "Si hoy no tienes un empleo o negocio activo, hay que explicar con nombre y motivo quién es la empresa o invitante que cubre el viaje."
    : hostUs
      ? "Cuando un anfitrión en EE. UU. paga el viaje, debes dejar claro cómo sostienes tu vida en Colombia sin depender de quedarte allá."
      : "Financiar el viaje con recursos propios o del hogar en Colombia es el escenario más directo para el cónsul.";

  return { id: "solvency", name: "Solvencia financiera", status, label: STATUS_WORD[status], text };
}

function evaluateHistory(answers: ScanAnswers): PillarResult {
  const refused = answers.visaHistory === "refused";
  const longFreelance = (answers.durationDays ?? 12) > 30 && answers.occupation === "freelance";
  const firstTrip = answers.travelHistory === "none";
  let status: PillarStatus = refused ? "sensitive" : longFreelance ? "clarify" : "solid";
  if (!refused && firstTrip && (answers.ties?.length ?? 0) < 2) status = worse(status, "clarify");

  const text = refused
    ? "Con una negación previa bajo 214(b), tu DS-160 nuevo debe mostrar claramente qué cambió desde tu última entrevista y sin contradecir el anterior."
    : longFreelance
      ? "Una estadía larga con trabajo independiente pide una historia coherente entre fechas, clientes y fecha de regreso."
      : firstTrip
        ? "No haber viajado antes no cierra la puerta; el cónsul se apoyará más en tu actividad y lazos en Colombia."
        : "No hay contradicciones abiertas entre tu duración de viaje, tu financiación y tu historial.";

  return { id: "history", name: "Historial y coherencia", status, label: STATUS_WORD[status], text };
}

function buildVerdict(answers: ScanAnswers, pillars: PillarResult[]): VerdictResult {
  const hasSensitive = pillars.some((pillar) => pillar.status === "sensitive");
  const hasClarify = pillars.some((pillar) => pillar.status === "clarify");
  const days = answers.durationDays ?? 12;
  const tags = [
    `${purposeLabel(answers)} · ${durationLabel(days)}`,
    occupationLabel(answers),
    answers.visaHistory === "refused"
      ? "Segundo intento (214(b))"
      : answers.visaHistory === "renewal"
        ? "Renovación"
        : "Primera vez",
  ];

  if (!hasSensitive && !hasClarify) {
    return {
      kicker: "Diagnóstico B1/B2 · Perfil coherente",
      kickerTone: "solid",
      title: "Tu perfil tiene una base sólida para entrevista",
      summary:
        "Tus respuestas cuadran entre sí bajo los 4 criterios de la sección 214(b). El foco ahora es trasladar esta misma coherencia al DS-160 en inglés sin errores de fechas ni traducciones confusas.",
      tags,
    };
  }

  if (hasSensitive) {
    return {
      kicker: "Diagnóstico B1/B2 · Atención prioritaria",
      kickerTone: "alert",
      title: "Conviene fortalecer 1 punto clave antes de aplicar",
      summary:
        "Detectamos un punto sensible que los cónsules revisan con lupa en Bogotá. Aclararlo bien en tu DS-160 y en tu preparación marca la diferencia entre una entrevista tensa y una clara.",
      tags,
    };
  }

  const freelance = answers.occupation === "freelance";
  return {
    kicker: "Diagnóstico B1/B2 · Colombia",
    kickerTone: "alert",
    title: "Perfil sólido con 1 punto clave por aclarar",
    summary: freelance
      ? "Tu motivo de viaje y solvencia están bien encaminados. Solo conviene preparar una explicación clara y breve sobre tu actividad independiente en Colombia antes de llenar el DS-160."
      : "Tu motivo de viaje y solvencia están bien encaminados. Solo conviene preparar una explicación clara y breve sobre el punto por aclarar antes de llenar el DS-160.",
    tags,
  };
}

function buildInterviewQuestions(answers: ScanAnswers): InterviewQuestion[] {
  const days = answers.durationDays ?? 12;
  const freelance = answers.occupation === "freelance";
  const refused = answers.visaHistory === "refused";
  const hostUs = answers.funding === "host_us";

  const occupationQuestion: InterviewQuestion = {
    question: "«¿A qué se dedica exactamente en Colombia y cómo sostiene sus gastos?»",
    why: "Busca confirmar que tu ingreso es estable y que no necesitas trabajar en Estados Unidos.",
    tip: freelance
      ? "Explica tu servicio en una frase simple (qué haces, desde hace cuánto y tu ingreso mensual promedio en pesos). Deja claro que tu operación y vida están en Colombia."
      : "Nombra tu cargo, la empresa o negocio y el tiempo que llevas ahí. Responde directo y sin dar rodeos innecesarios.",
  };

  const tripQuestion: InterviewQuestion = {
    question: `«¿Por qué eligió viajar ${days} días y qué planea hacer allá?»`,
    why: "Cruza tu respuesta verbal con el campo “Intended length of stay” de tu DS-160.",
    tip: `Menciona la ciudad principal y el motivo concreto (${purposeLabel(answers).toLowerCase()}). Evita decir “lo que me den” o cambiar los días respecto a tu formulario.`,
  };

  const returnQuestion: InterviewQuestion = refused
    ? {
        question: "«Desde la última solicitud, ¿qué cambió en su situación en Colombia?»",
        why: "Con una negación previa bajo 214(b), el cónsul compara tu historia nueva con el DS-160 anterior.",
        tip: "Di en una frase qué es distinto hoy: más tiempo en el empleo, un contrato, un negocio o un lazo familiar concreto. No contradigas fechas ni cargos del formulario anterior.",
      }
    : hostUs
      ? {
          question: "«Si alguien en Estados Unidos cubre el viaje, ¿qué lo hace volver a Colombia?»",
          why: "Cuando un anfitrión paga, el cónsul revisa con más cuidado que tu vida y tus gastos siguen anclados aquí.",
          tip: "Nombra quién te espera, tu trabajo o estudios y la fecha de regreso. Deja claro que el apoyo es para el viaje, no para quedarte.",
        }
      : {
          question: "«¿Quién se hace cargo de sus compromisos mientras está de viaje?»",
          why: "Evalúa tu arraigo real bajo la sección 214(b) y tu fecha concreta de regreso.",
          tip: "Menciona brevemente tus vacaciones aprobadas, clientes programados o familia en Colombia que confirma tu regreso.",
        };

  return [occupationQuestion, tripQuestion, returnQuestion];
}

export function evaluateDiagnostic(input: ScanAnswers | unknown): DiagnosticResult {
  const answers = parseScanAnswers(input);
  const pillars = [
    evaluatePurpose(answers),
    evaluateTies(answers),
    evaluateSolvency(answers),
    evaluateHistory(answers),
  ];
  const result: DiagnosticResult = {
    complete: isScanComplete(answers),
    verdict: buildVerdict(answers, pillars),
    pillars,
    questions: buildInterviewQuestions(answers),
  };
  assertLegalOutput(result);
  return result;
}

export function pillarAxisWords(result: DiagnosticResult): Record<string, PillarWord> {
  return Object.fromEntries(result.pillars.map((pillar) => [pillar.id, pillar.label]));
}

export function assertLegalOutput(value: unknown): void {
  const serialized = JSON.stringify(value);
  if (FORBIDDEN_OUTPUT.test(serialized)) {
    throw new Error("Diagnostic output violates the legal language constraint");
  }
}
