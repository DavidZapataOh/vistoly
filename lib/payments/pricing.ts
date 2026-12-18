import {
  CONSULAR_FEE_USD,
  EXTRA_PERSON_COP,
  FIRST_PERSON_COP,
  MAX_PEOPLE,
  MIN_PEOPLE,
  RADAR_GROUP_COP,
  type PriceQuote,
  type QuoteLine,
  type QuoteMember,
} from "./types";

export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PricingError";
  }
}

export function assertPeopleCount(people: number): void {
  if (!Number.isInteger(people) || people < MIN_PEOPLE || people > MAX_PEOPLE) {
    throw new PricingError("El grupo debe tener entre 1 y 6 personas");
  }
}

export function serviceFeeForIndex(index: number, isSecondAttempt: boolean): number {
  if (isSecondAttempt) return 0;
  return index === 0 ? FIRST_PERSON_COP : EXTRA_PERSON_COP;
}

export function quoteFromMembers(input: {
  groupId: string;
  members: QuoteMember[];
  includeRadar?: boolean;
  clientAmountCop?: unknown;
}): PriceQuote {
  void input.clientAmountCop;
  const people = input.members.length;
  assertPeopleCount(people);

  const lines: QuoteLine[] = [];
  let extraPeopleCop = 0;
  let serviceTotalCop = 0;
  let secondAttempt = false;

  input.members.forEach((member, index) => {
    const fee = serviceFeeForIndex(index, member.isSecondAttempt);
    serviceTotalCop += fee;
    if (index > 0 && !member.isSecondAttempt) extraPeopleCop += EXTRA_PERSON_COP;
    if (member.isSecondAttempt) {
      secondAttempt = true;
      lines.push({
        key: "segundo_intento",
        label: "Segundo intento · sin costo de servicio",
        amountCop: 0,
      });
    } else if (index === 0) {
      lines.push({
        key: "titular",
        label: "DS-160 y preparación · titular",
        amountCop: FIRST_PERSON_COP,
      });
    } else {
      lines.push({
        key: "acompanante",
        label: "Acompañante",
        amountCop: EXTRA_PERSON_COP,
      });
    }
  });

  const includeRadar = Boolean(input.includeRadar);
  const radarTotalCop = includeRadar ? RADAR_GROUP_COP : 0;
  if (includeRadar) {
    lines.push({
      key: "radar",
      label: "Adelantar cita · todo el grupo",
      amountCop: RADAR_GROUP_COP,
    });
  }

  const consularFeeUsd = CONSULAR_FEE_USD * people;
  lines.push({
    key: "tasa_consular",
    label: `Tasa consular · USD ${CONSULAR_FEE_USD} × ${people}`,
    amountUsd: consularFeeUsd,
  });

  return {
    groupId: input.groupId,
    people,
    firstPersonCop: FIRST_PERSON_COP,
    extraPeopleCop,
    serviceTotalCop,
    consularFeeUsd,
    secondAttempt,
    radarFeeCop: RADAR_GROUP_COP,
    radarTotalCop,
    lines,
  };
}

export function quoteFromPeopleCount(input: {
  groupId: string;
  people: number;
  secondAttemptCount?: number;
  includeRadar?: boolean;
  clientAmountCop?: unknown;
}): PriceQuote {
  assertPeopleCount(input.people);
  const secondAttemptCount = input.secondAttemptCount ?? 0;
  if (!Number.isInteger(secondAttemptCount) || secondAttemptCount < 0 || secondAttemptCount > input.people) {
    throw new PricingError("El número de segundos intentos no es válido");
  }

  const members: QuoteMember[] = Array.from({ length: input.people }, (_, index) => ({
    isSecondAttempt: index >= input.people - secondAttemptCount,
  }));

  return quoteFromMembers({
    groupId: input.groupId,
    members,
    includeRadar: input.includeRadar,
    clientAmountCop: input.clientAmountCop,
  });
}

export function landingCalculatorTotal(people: number, includeRadar: boolean): number {
  assertPeopleCount(people);
  return FIRST_PERSON_COP + (people - 1) * EXTRA_PERSON_COP + (includeRadar ? RADAR_GROUP_COP : 0);
}
