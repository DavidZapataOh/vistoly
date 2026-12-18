import { quoteFromMembers, quoteFromPeopleCount } from "./pricing";
import type { OrderKind, PriceQuote, QuoteMember } from "./types";

export interface GroupQuoteInput {
  groupId: string;
  members: QuoteMember[];
  includeRadar?: boolean;
  clientAmountCop?: unknown;
  kind?: OrderKind;
}

export function buildGroupQuote(input: GroupQuoteInput): PriceQuote {
  return quoteFromMembers({
    groupId: input.groupId,
    members: input.members,
    includeRadar: input.kind === "radar" ? true : input.includeRadar,
    clientAmountCop: input.clientAmountCop,
  });
}

export function amountDueNowCop(quote: PriceQuote, kind: OrderKind = "ds160"): number {
  if (kind === "radar") return quote.radarFeeCop;
  return quote.serviceTotalCop;
}

export function quoteIgnoringClientAmount(
  groupId: string,
  people: number,
  body: Record<string, unknown> | null | undefined,
): PriceQuote {
  return quoteFromPeopleCount({
    groupId,
    people,
    clientAmountCop: body?.amountCop ?? body?.amount ?? body?.total,
  });
}
