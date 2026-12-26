export type OrderKind = "ds160" | "radar";
export type RadarChargeState = "no_aplica" | "pendiente_confirmacion" | "cobrable" | "cobrado";

export interface QuoteMember {
  isSecondAttempt: boolean;
}

export interface PriceQuote {
  groupId: string;
  people: number;
  firstPersonCop: 199000;
  extraPeopleCop: number;
  serviceTotalCop: number;
  consularFeeUsd: number;
  secondAttempt: boolean;
  radarFeeCop: 100000;
  radarTotalCop: number;
  lines: QuoteLine[];
}

export interface QuoteLine {
  key: "titular" | "acompanante" | "segundo_intento" | "radar" | "tasa_consular";
  label: string;
  amountCop?: number;
  amountUsd?: number;
}

export interface PaymentIntent {
  orderId: string;
  reference: string;
  amountCop: number;
  amountInCents: number;
  currency: "COP";
  checkoutUrl: string | null;
  paymentLink?: string;
}

export const FIRST_PERSON_COP = 199_000 as const;
export const EXTRA_PERSON_COP = 149_000 as const;
export const RADAR_GROUP_COP = 100_000 as const;
export const CONSULAR_FEE_USD = 185 as const;
export const MIN_PEOPLE = 1;
export const MAX_PEOPLE = 6;
