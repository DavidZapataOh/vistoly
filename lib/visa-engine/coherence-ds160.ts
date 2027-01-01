import { copyForRule } from "@/lib/expediente/flag-copy";
import { contradictions } from "@/lib/expediente/wizard";
import { entryAnswers, readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { ds160FieldById, US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import { ageInBogota, bogotaIsoDate } from "@/lib/expediente/adult-age";
import { datesAgainstBirth, isWorking, reversedDates } from "@/lib/expediente/work";
import { isFieldVisible } from "@/lib/visa-engine/mapping";
import type { Axis, FlagSeverity } from "@/lib/db/types";
import type { ScanAnswers } from "@/lib/visa-engine/types";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

export interface CoherenceRuleFlag {
  ruleId: string;
  source: "regla";
  severity: FlagSeverity;
  axis: Axis;
  citation: string | null;
  titleEs: string;
  detailEs: string;
  chapter: string;
}

export interface GroupCompanionContext {
  memberCount: number;
  companionNames: string[];
}

const REVERSED_DATE_COPY: Record<string, { ruleId: string; titleEs: string; chapter: string }> = {
  previousJobEnd: {
    ruleId: "employment_end_before_start",
    titleEs: "El trabajo anterior termina antes de empezar",
    chapter: "trabajo-estudios",
  },
  schoolEnd: {
    ruleId: "school_end_before_start",
    titleEs: "Los estudios terminan antes de empezar",
    chapter: "trabajo-estudios",
  },
  militaryEnd: {
    ruleId: "military_end_before_start",
    titleEs: "El servicio militar termina antes de empezar",
    chapter: "antecedentes",
  },
};

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return null;
}

function parseIso(value: unknown): Date | null {
  const raw = asString(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

function yes(value: unknown): boolean {
  return value === "yes" || value === true;
}

function no(value: unknown): boolean {
  return value === "no" || value === false;
}

function flag(
  partial: Omit<CoherenceRuleFlag, "source">,
): CoherenceRuleFlag {
  return { source: "regla", ...partial };
}

export function evaluateDs160Coherence(input: {
  ds160: Ds160Answers;
  scanner?: ScanAnswers | null;
  group?: GroupCompanionContext | null;
  today?: Date;
}): CoherenceRuleFlag[] {
  const answers = input.ds160;
  const scanner = input.scanner ?? {};
  const today = input.today ?? new Date();
  const flags: CoherenceRuleFlag[] = [];

  const isAsked = (id: string) => {
    const field = ds160FieldById(id);
    return !field || isFieldVisible(field, answers);
  };
  const expiry = parseIso(answers.passportExpiryDate);
  const arrival = parseIso(answers.arrivalDate);
  const tripEnd =
    parseIso(answers.tripEndDate) ??
    (arrival && asNumber(answers.stayLengthDays) !== null
      ? addDays(arrival, Math.max(0, (asNumber(answers.stayLengthDays) ?? 1) - 1))
      : null);

  const day = parseIso(bogotaIsoDate(today))!;
  const married = parseIso(answers.marriageDate);
  const ended = parseIso(answers.marriageEndDate);
  const age = ageInBogota(asString(answers.birthDate), today);
  const livesApart = ["married", "common_law", "separated"].includes(asString(answers.maritalStatus)) && no(answers.spouseSameAddress) && !yes(answers.spouseAddressUnknown);
  const partnerInUs = answers.usContactRelationship === "spouse" || (livesApart && answers.spouseAddressCountry === "USA");
  const checks: Array<[boolean, Omit<CoherenceRuleFlag, "source" | "citation">]> = [
    [
      Boolean(arrival && arrival.getTime() < day.getTime() - 86_400_000),
      {
        ruleId: "arrival_in_past",
        severity: "roja",
        axis: "plan_viaje",
        titleEs: "La fecha de ida ya pasó",
        detailEs: "Pon la fecha en que piensas viajar ahora.",
        chapter: "plan-viaje",
      },
    ],
    [
      Boolean(answers.maritalStatus === "divorced" && married && ended && ended.getTime() < married.getTime()),
      {
        ruleId: "marriage_end_before_start",
        severity: "roja",
        axis: "coherencia",
        titleEs: "El matrimonio termina antes de empezar",
        detailEs: "Revisa la fecha del matrimonio y la fecha en que terminó.",
        chapter: "familia",
      },
    ],
    [
      Boolean(answers.payer === "employer" && asString(answers.workStatus) !== "" && !isWorking(answers)),
      {
        ruleId: "payer_employer_without_job",
        severity: "roja",
        axis: "finanzas",
        titleEs: "Pusiste que paga tu empresa, pero no tienes empleo",
        detailEs: "Cambia quién paga el viaje, o revisa a qué te dedicas.",
        chapter: "plan-viaje",
      },
    ],
    [
      Boolean(partnerInUs && no(answers.immediateRelativesInUs)),
      {
        ruleId: "partner_in_us_missing",
        severity: "roja",
        axis: "coherencia",
        titleEs: "Tu pareja está en Estados Unidos y no la pusiste en tu familia",
        detailEs: "Agrégala en la pregunta sobre tu familia en Estados Unidos.",
        chapter: "familia",
      },
    ],
    [
      Boolean(answers.usContactRelationship === "relative" && no(answers.immediateRelativesInUs) && no(answers.otherRelativesInUs)),
      {
        ruleId: "relative_contact_missing",
        severity: "ambar",
        axis: "coherencia",
        titleEs: "Tu contacto es familiar, pero dijiste que no tienes familia allá",
        detailEs: "Revisa si ese familiar va en la pregunta sobre tu familia en Estados Unidos.",
        chapter: "familia",
      },
    ],
    [
      Boolean(answers.payer === "self" && age !== null && age < 14),
      {
        ruleId: "child_pays_own_trip",
        severity: "ambar",
        axis: "finanzas",
        titleEs: "Un niño aparece pagando su propio viaje",
        detailEs: "Lo normal es que lo pague su papá o su mamá. Revisa quién paga.",
        chapter: "plan-viaje",
      },
    ],
  ];
  for (const [found, rule] of checks) if (found) flags.push(flag({ ...rule, citation: null }));

  if (expiry) {
    // A passport that expires today still is valid today.
    if (expiry.getTime() < day.getTime()) {
      flags.push(
        flag({
          ruleId: "passport_expired",
          severity: "roja",
          axis: "coherencia",
          citation: null,
          titleEs: "El pasaporte está vencido",
          detailEs: "El pasaporte debe estar vigente para viajar. Actualiza la fecha de vencimiento o el documento.",
          chapter: "pasaporte-personal",
        }),
      );
    } else if (arrival && expiry.getTime() < arrival.getTime()) {
      flags.push(
        flag({
          ruleId: "passport_expires_before_trip",
          severity: "roja",
          axis: "plan_viaje",
          citation: null,
          titleEs: "El pasaporte vence antes del viaje",
          detailEs: "La fecha de vencimiento queda antes de la llegada prevista a Estados Unidos.",
          chapter: "pasaporte-personal",
        }),
      );
    } else if (tripEnd && expiry.getTime() < tripEnd.getTime()) {
      flags.push(
        flag({
          ruleId: "passport_expires_during_trip",
          severity: "roja",
          axis: "plan_viaje",
          citation: null,
          titleEs: "El pasaporte vence durante el viaje",
          detailEs: "El documento vence antes de la fecha prevista de salida de Estados Unidos.",
          chapter: "pasaporte-personal",
        }),
      );
    } else if (arrival && expiry.getTime() < addMonths(arrival, 6).getTime()) {
      flags.push(
        flag({
          ruleId: "passport_expires_within_six_months",
          severity: "ambar",
          axis: "plan_viaje",
          citation: "CBP Six-Month Passport Validity Update, 18 December 2025",
          titleEs: "El pasaporte vence en menos de 6 meses",
          detailEs:
            "Colombia está en la lista de exención de seis meses de CBP: el pasaporte debe cubrir la estadía prevista, no seis meses extra. Igual conviene renovarlo si vence pronto. Esto no bloquea el pago.",
          chapter: "pasaporte-personal",
        }),
      );
    }
  }

  const birth = parseIso(answers.birthDate);
  const issued = parseIso(answers.passportIssueDate);
  if (birth && issued && birth.getTime() >= issued.getTime()) {
    flags.push(
      flag({
        ruleId: "birth_after_passport_issue",
        severity: "roja",
        axis: "coherencia",
        citation: null,
        titleEs: "La fecha de nacimiento no es anterior a la expedición",
        detailEs: "La fecha de nacimiento debe ser anterior a la fecha de expedición del pasaporte.",
        chapter: "pasaporte-personal",
      }),
    );
  }
  if (issued && arrival && issued.getTime() > arrival.getTime()) {
    flags.push(
      flag({
        ruleId: "passport_issued_after_trip",
        severity: "roja",
        axis: "coherencia",
        citation: null,
        titleEs: "El pasaporte se expide después del viaje",
        detailEs: "La fecha de expedición debe ser anterior a la llegada prevista.",
        chapter: "pasaporte-personal",
      }),
    );
  }
  if (arrival && tripEnd && arrival.getTime() > tripEnd.getTime()) {
    flags.push(
      flag({
        ruleId: "trip_end_before_start",
        severity: "roja",
        axis: "plan_viaje",
        citation: null,
        titleEs: "La salida es anterior a la llegada",
        detailEs: "La fecha de salida debe ser igual o posterior a la fecha de llegada.",
        chapter: "plan-viaje",
      }),
    );
  }

  for (const id of reversedDates(answers).filter(isAsked)) {
    const copy = REVERSED_DATE_COPY[id];
    if (!copy) continue;
    flags.push(
      flag({
        ruleId: copy.ruleId,
        severity: "roja",
        axis: "arraigo",
        citation: null,
        titleEs: copy.titleEs,
        detailEs: "La fecha en que terminaste debe ser posterior a la fecha en que empezaste.",
        chapter: copy.chapter,
      }),
    );
  }

  /** The first question with the problem. Other jobs, trips and marriages have answers of their own, so they count too. */
  const firstWith = (problemsIn: (given: Ds160Answers) => string[]) =>
    problemsIn(answers).find(isAsked) ??
    US_B1B2_DS160_SCHEMA.fields.find((field) => {
      const group = field.type === "repeat" && isAsked(field.id) ? repeatGroup(field.id) : undefined;
      return group && readEntries(group, answers[field.id]).some((entry) => problemsIn(entryAnswers(group, answers, entry)).some((id) => group.fields.includes(id)));
    })?.id;
  const impossible = firstWith(datesAgainstBirth);
  // Each of these is stopped on its own screen too, but the other answer can change later.
  const contradicted = firstWith((given) => contradictions(given).map((issue) => issue.id));
  for (const [rule, fieldId] of [["date_against_birth", impossible], ["answers_contradict", contradicted]] as const) {
    if (!fieldId) continue;
    const ruleId = `${rule}:${fieldId}`;
    const { titleEs, detailEs, chapter } = copyForRule(ruleId);
    flags.push(flag({ ruleId, severity: "roja", axis: "coherencia", citation: null, titleEs, detailEs, chapter }));
  }

  const rawPayer = asString(answers.payer);
  // The diagnosis has one answer for the employer and for a company that invites.
  const dsPayer = rawPayer === "company" ? "employer" : rawPayer;
  if (scanner.funding && dsPayer && scanner.funding !== dsPayer && dsPayer !== "other") {
    flags.push(
      flag({
        ruleId: "payer_mismatch_scanner",
        severity: "ambar",
        axis: "finanzas",
        citation: "The arrangements which the applicant has made for defraying the expenses of their visit and return abroad must be adequate to prevent their obtaining unlawful employment in the United States.",
        titleEs: "Quién paga el viaje no coincide con el diagnóstico",
        detailEs: "En el diagnóstico indicaste otra fuente de pago. El cónsul cruza esa respuesta con el DS-160.",
        chapter: "plan-viaje",
      }),
    );
  }

  const traveling = asString(answers.travelingWithOthers);
  const memberCount = input.group?.memberCount ?? 1;
  if (scanner.companion === "solo" && traveling === "yes") {
    flags.push(
      flag({
        ruleId: "companions_vs_scanner_solo",
        severity: "ambar",
        axis: "plan_viaje",
        citation: null,
        titleEs: "El diagnóstico dice que viajas solo",
        detailEs: "En el expediente marcaste acompañantes. Revisa cuál de las dos respuestas es la correcta.",
        chapter: "acompanantes",
      }),
    );
  }
  if (scanner.companion && scanner.companion !== "solo" && traveling === "no") {
    flags.push(
      flag({
        ruleId: "companions_vs_scanner_group",
        severity: "ambar",
        axis: "plan_viaje",
        citation: null,
        titleEs: "El diagnóstico indica que viajas acompañado",
        detailEs: "En el expediente marcaste que viajas sin otras personas.",
        chapter: "acompanantes",
      }),
    );
  }
  if (memberCount > 1 && traveling === "no") {
    flags.push(
      flag({
        ruleId: "companions_vs_group_members",
        severity: "ambar",
        axis: "plan_viaje",
        citation: null,
        titleEs: "El grupo tiene más de una persona",
        detailEs: "Tu grupo familiar tiene acompañantes, pero el DS-160 dice que viajas sin otras personas.",
        chapter: "acompanantes",
      }),
    );
  }
  if (memberCount <= 1 && traveling === "yes" && scanner.companion === "family") {
    flags.push(
      flag({
        ruleId: "family_companions_missing_from_group",
        severity: "ambar",
        axis: "plan_viaje",
        citation: null,
        titleEs: "Declaraste viaje en familia",
        detailEs: "Si tus familiares también piden visa, agrégalos al grupo para que cada uno tenga su DS-160.",
        chapter: "acompanantes",
      }),
    );
  }

  const scannerRefused = scanner.visaHistory === "refused";
  const dsRefused = yes(answers.visaRefused);
  const dsRefusedNo = no(answers.visaRefused);

  if (scannerRefused && dsRefusedNo) {
    flags.push(
      flag({
        ruleId: "prior_denial_scanner_vs_ds160",
        severity: "ambar",
        axis: "coherencia",
        citation: "If an applicant for a B-1/B-2 visa fails to meet one or more of the above criteria, you must refuse the applicant under INA 214(b).",
        titleEs: "La negativa anterior no aparece en el DS-160",
        detailEs: "En el diagnóstico indicaste una negativa 214(b). Viajes anteriores debe declarar esa negativa.",
        chapter: "viajes-anteriores",
      }),
    );
  }
  if (!scannerRefused && scanner.visaHistory && dsRefused) {
    flags.push(
      flag({
        ruleId: "prior_denial_ds160_vs_scanner",
        severity: "ambar",
        axis: "coherencia",
        citation: null,
        titleEs: "El DS-160 declara una negativa que el diagnóstico no mencionó",
        detailEs: "Revisa el historial consular para que el diagnóstico y el expediente digan lo mismo.",
        chapter: "viajes-anteriores",
      }),
    );
  }
  const scannerDays = scanner.durationDays;
  const dsDays = asNumber(answers.stayLengthDays);
  if (typeof scannerDays === "number" && dsDays !== null && Math.abs(scannerDays - dsDays) >= 7) {
    flags.push(
      flag({
        ruleId: "stay_length_mismatch_scanner",
        severity: "ambar",
        axis: "plan_viaje",
        citation: "The period projected for the visit must be consistent with the stated purpose of the trip.",
        titleEs: "La duración del viaje no coincide con el diagnóstico",
        detailEs: "El diagnóstico y el expediente indican duraciones distintas. El cónsul compara las fechas con lo que cuentas.",
        chapter: "plan-viaje",
      }),
    );
  }

  return flags;
}

export function openRedFlags(flags: Array<{ severity: string; resolvedAt?: string | null; resolved_at?: string | null }>) {
  return flags.filter((item) => item.severity === "roja" && !item.resolvedAt && !item.resolved_at);
}
