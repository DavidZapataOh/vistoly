import type { Td3Fields, Td3ParseResult } from "@/lib/mrz/parse";

export type CollectedFields = Td3Fields;

/** Votes for each answer, and the one with the most. */
class Votes {
  private counts = new Map<string, number>();
  add(value: string) {
    if (value) this.counts.set(value, (this.counts.get(value) ?? 0) + 1);
  }
  get top(): { value: string; count: number } {
    const sorted = [...this.counts].sort((a, b) => b[1] - a[1]);
    return sorted[0] ? { value: sorted[0][0], count: sorted[0][1] } : { value: "", count: 0 };
  }
}

/**
 * One frame has a reflection on the number and the next one on a date. Each answer is kept from the frames where it was
 * read well, so nobody needs a single perfect photo. The number and the dates count only when their check digit proves them.
 */
export function createCollector() {
  const empty = () => ({ number: new Votes(), birth: new Votes(), expiry: new Votes(), surnames: new Votes(), given: new Votes(), country: new Votes(), sex: new Votes() });
  let votes = empty();
  let complete = false;
  let last: Td3Fields | null = null;
  return {
    add(result: Td3ParseResult) {
      const { fields, checks } = result;
      if (!fields) return;
      // Another passport in front of the camera (a family scans several) starts from zero, so two people never mix.
      const proven = [
        [checks.passportNumber, fields.passportNumber, votes.number.top.value],
        [checks.birthDate, fields.birthDate, votes.birth.top.value],
        [checks.expiryDate, fields.expiryDate, votes.expiry.top.value],
      ].filter(([proved, , known]) => proved && known);
      if (proven.length > 1 && proven.every(([, read, known]) => read !== known)) {
        votes = empty();
        complete = false;
      }
      last = fields;
      complete ||= result.complete;
      if (checks.passportNumber) votes.number.add(fields.passportNumber);
      if (checks.birthDate) votes.birth.add(fields.birthDate);
      if (checks.expiryDate) votes.expiry.add(fields.expiryDate);
      // The rest of the line is trusted only when the dates next to it are right.
      if (checks.birthDate && checks.expiryDate) votes.sex.add(fields.sex);
      if (checks.birthDate || checks.expiryDate) votes.country.add(fields.nationality);
      // No check digit covers the names, so a line with odd pieces in it is left for a better frame.
      const words = `${fields.surnames} ${fields.givenNames}`.split(" ");
      if (fields.surnames && fields.givenNames && !/[0-9]/.test(words.join("")) && words.every((word) => word.length < 20)) {
        votes.surnames.add(fields.surnames);
        votes.given.add(fields.givenNames);
      }
    },
    /**
     * The answers, or null while something is missing. Two readings must agree on each one, because a check digit is
     * right by luck one time in ten and nothing covers the names. Only a line where every digit matches counts alone.
     * At the `end` of a photo, the sex or the country may stay empty and the traveler picks it on the next screen.
     */
    read(end = false): CollectedFields | null {
      const pick = (vote: Votes, enough = 2) => (vote.top.count >= enough ? vote.top.value : "");
      const proven = complete ? 1 : 2;
      const fields = {
        surnames: pick(votes.surnames),
        givenNames: pick(votes.given),
        passportNumber: pick(votes.number, proven),
        birthDate: pick(votes.birth, proven),
        expiryDate: pick(votes.expiry, proven),
        nationality: pick(votes.country),
        sex: pick(votes.sex) as Td3Fields["sex"],
      };
      const { nationality, sex, ...needed } = fields;
      if (!last || Object.values(needed).some((value) => !value)) return null;
      if (!end && (!nationality || !sex)) return null;
      return { ...last, ...fields };
    },
  };
}

export type Collector = ReturnType<typeof createCollector>;
