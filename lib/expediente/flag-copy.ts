import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";

export const RULE_FLAG_COPY: Record<string, { titleEs: string; detailEs: string; chapter: string }> = {
  arrival_in_past: {
    titleEs: "La fecha de ida ya pasó",
    detailEs: "Pon la fecha en que piensas viajar ahora.",
    chapter: "plan-viaje",
  },
  marriage_end_before_start: {
    titleEs: "El matrimonio termina antes de empezar",
    detailEs: "Revisa la fecha del matrimonio y la fecha en que terminó.",
    chapter: "familia",
  },
  payer_employer_without_job: {
    titleEs: "Pusiste que paga tu empresa, pero no tienes empleo",
    detailEs: "Cambia quién paga el viaje, o revisa a qué te dedicas.",
    chapter: "plan-viaje",
  },
  partner_in_us_missing: {
    titleEs: "Tu pareja está en Estados Unidos y no la pusiste en tu familia",
    detailEs: "Agrégala en la pregunta sobre tu familia en Estados Unidos.",
    chapter: "familia",
  },
  relative_contact_missing: {
    titleEs: "Tu contacto es familiar, pero dijiste que no tienes familia allá",
    detailEs: "Revisa si ese familiar va en la pregunta sobre tu familia en Estados Unidos.",
    chapter: "familia",
  },
  child_pays_own_trip: {
    titleEs: "Un niño aparece pagando su propio viaje",
    detailEs: "Lo normal es que lo pague su papá o su mamá. Revisa quién paga.",
    chapter: "plan-viaje",
  },
  passport_expired: {
    titleEs: "El pasaporte está vencido",
    detailEs: "El pasaporte debe estar vigente para viajar. Actualiza la fecha de vencimiento o el documento.",
    chapter: "pasaporte-personal",
  },
  passport_expires_before_trip: {
    titleEs: "El pasaporte vence antes del viaje",
    detailEs: "La fecha de vencimiento queda antes de la llegada prevista a Estados Unidos.",
    chapter: "pasaporte-personal",
  },
  passport_expires_during_trip: {
    titleEs: "El pasaporte vence durante el viaje",
    detailEs: "El documento vence antes de la fecha prevista de salida de Estados Unidos.",
    chapter: "pasaporte-personal",
  },
  passport_expires_within_six_months: {
    titleEs: "El pasaporte vence en menos de 6 meses",
    detailEs:
      "Colombia está en la lista de exención de seis meses de CBP: el pasaporte debe cubrir la estadía prevista, no seis meses extra. Igual conviene renovarlo si vence pronto. Esto no bloquea el pago.",
    chapter: "pasaporte-personal",
  },
  birth_after_passport_issue: {
    titleEs: "La fecha de nacimiento no es anterior a la expedición",
    detailEs: "La fecha de nacimiento debe ser anterior a la fecha de expedición del pasaporte.",
    chapter: "pasaporte-personal",
  },
  passport_issued_after_trip: {
    titleEs: "El pasaporte se expide después del viaje",
    detailEs: "La fecha de expedición debe ser anterior a la llegada prevista.",
    chapter: "pasaporte-personal",
  },
  trip_end_before_start: {
    titleEs: "La salida es anterior a la llegada",
    detailEs: "La fecha de salida debe ser igual o posterior a la fecha de llegada.",
    chapter: "plan-viaje",
  },
  employment_end_before_start: {
    titleEs: "El empleo termina antes de empezar",
    detailEs: "La fecha de fin del cargo debe ser igual o posterior a la fecha de inicio.",
    chapter: "trabajo-estudios",
  },
  payer_mismatch_scanner: {
    titleEs: "Quién paga el viaje no coincide con el diagnóstico",
    detailEs: "En el diagnóstico indicaste otra fuente de pago. El cónsul cruza esa respuesta con el DS-160.",
    chapter: "plan-viaje",
  },
  companions_vs_scanner_solo: {
    titleEs: "El diagnóstico dice que viajas solo",
    detailEs: "En el expediente marcaste acompañantes. Revisa cuál de las dos respuestas es la correcta.",
    chapter: "acompanantes",
  },
  companions_vs_scanner_group: {
    titleEs: "El diagnóstico indica que viajas acompañado",
    detailEs: "En el expediente marcaste que viajas sin otras personas.",
    chapter: "acompanantes",
  },
  companions_vs_group_members: {
    titleEs: "El grupo tiene más de una persona",
    detailEs: "Tu grupo familiar tiene acompañantes, pero el DS-160 dice que viajas sin otras personas.",
    chapter: "acompanantes",
  },
  family_companions_missing_from_group: {
    titleEs: "Declaraste viaje en familia",
    detailEs: "Si tus familiares también piden visa, agrégalos al grupo para que cada uno tenga su DS-160.",
    chapter: "acompanantes",
  },
  prior_denial_scanner_vs_ds160: {
    titleEs: "La negativa anterior no aparece en el DS-160",
    detailEs: "En el diagnóstico indicaste una negativa 214(b). Viajes anteriores debe declarar esa negativa.",
    chapter: "viajes-anteriores",
  },
  prior_denial_ds160_vs_scanner: {
    titleEs: "El DS-160 declara una negativa que el diagnóstico no mencionó",
    detailEs: "Revisa el historial consular para que el diagnóstico y el expediente digan lo mismo.",
    chapter: "viajes-anteriores",
  },
  school_end_before_start: {
    titleEs: "Los estudios terminan antes de empezar",
    detailEs: "Revisa las dos fechas de tus estudios.",
    chapter: "trabajo-estudios",
  },
  military_end_before_start: {
    titleEs: "El servicio militar termina antes de empezar",
    detailEs: "Revisa las dos fechas del servicio militar.",
    chapter: "antecedentes",
  },
  stay_length_mismatch_scanner: {
    titleEs: "La duración del viaje no coincide con el diagnóstico",
    detailEs: "El diagnóstico y el expediente indican duraciones distintas. El cónsul compara las fechas con lo que cuentas.",
    chapter: "plan-viaje",
  },
};

const UNKNOWN_RULE = {
  titleEs: "Punto por revisar",
  detailEs: "Hay una contradicción que conviene aclarar antes de continuar.",
  chapter: "plan-viaje",
};

export type FlagCopy = { titleEs: string; detailEs: string; chapter: string; fieldId?: string };

/** The rules about any question carry its id after a colon, so the review can open that question. */
export function copyForRule(ruleId: string | null | undefined): FlagCopy {
  const [rule, fieldId] = String(ruleId ?? "").split(":");
  const field = fieldId ? ds160FieldById(fieldId) : undefined;
  if (field && rule === "date_against_birth") {
    return {
      titleEs: "Hay una fecha que no cuadra con tu nacimiento",
      detailEs: `Revisa "${field.labelEs}" y tu fecha de nacimiento.`,
      chapter: field.chapter,
      fieldId: field.id,
    };
  }
  if (field && rule === "answers_contradict") {
    return { titleEs: "Hay dos respuestas que no cuadran", detailEs: `Revisa "${field.labelEs}".`, chapter: field.chapter, fieldId: field.id };
  }
  return RULE_FLAG_COPY[rule!] ?? UNKNOWN_RULE;
}
