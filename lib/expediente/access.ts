import type { GroupMemberRole } from "@/lib/db/types";

export function canReadTravelerAnswers(
  member: {
    role: GroupMemberRole | string;
    is_minor: boolean;
  },
  access?: { travelerOwnerId?: string | null; userId?: string | null },
): boolean {
  if (access?.userId) {
    return Boolean(access.travelerOwnerId && access.travelerOwnerId === access.userId);
  }
  return member.role === "titular" || member.is_minor === true;
}

export function displayNameForMember(input: {
  role: string;
  isMinor: boolean;
  givenNames?: string | null;
  surnames?: string | null;
  canReadAnswers: boolean;
}): { name: string; short: string; initials: string } {
  if (input.canReadAnswers) {
    const given = (input.givenNames ?? "").trim();
    const surnames = (input.surnames ?? "").trim();
    const full = `${given} ${surnames}`.trim();
    if (full) {
      const initials = `${given[0] ?? ""}${surnames[0] ?? given[1] ?? ""}`.toUpperCase();
      return { name: full, short: given || full, initials: initials || "VT" };
    }
  }
  if (input.role === "titular") return { name: "Titular", short: "Titular", initials: "TI" };
  if (input.isMinor) return { name: "Menor", short: "Menor", initials: "ME" };
  return { name: "Acompañante", short: "Acompañante", initials: "AC" };
}

export function roleLabel(role: string, isMinor: boolean): string {
  if (isMinor) return "Hijo menor";
  if (role === "titular") return "Titular";
  return "Acompañante";
}
