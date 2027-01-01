/** Answers the traveler writes together and the DS-160 takes one per box, with Add Another. */
const SEPARATORS: Record<string, RegExp> = {
  otherPhones: /[,;\n/]|\s+[yoe]\s+/i,
  otherEmails: /[,;/\s]+/,
  visitPlaces: /[,;\n/&+]|\s+[ye]\s+/i,
  organizationNames: /[,;\n]/,
  languages: /,/,
  countriesVisited: /,/,
  permanentResidenceCountry: /,/,
  socialOther: /[,;\n]/,
};

/** A loose sign between two places is not a place. */
const WRITTEN_IN_ENGLISH = new Set(["visitPlaces", "organizationNames"]);

const COMPANY_ENDING = /^(s\.?\s?a\.?(\s?s\.?)?|ltda\.?|inc\.?|llc\.?|e\.?\s?s\.?\s?p\.?)$/i;

export function isListAnswer(fieldId: string): boolean {
  return fieldId in SEPARATORS;
}

/** Each thing of the list on its own. A single answer is a list of one. */
export function splitAnswer(fieldId: string, text: string): string[] {
  const separator = SEPARATORS[fieldId];
  if (!separator) return text.trim() ? [text.trim()] : [];
  const parts = text.split(separator).map((part) => part.trim()).filter((part) => (WRITTEN_IN_ENGLISH.has(fieldId) ? /[\p{Script=Latin}\d]/u.test(part) : part));
  if (fieldId === "otherEmails") return parts.filter((part) => !/^[yoe]$/i.test(part));
  if (fieldId !== "organizationNames") return parts;
  // "Fundación Sol, S.A." is one organization.
  return parts.reduce<string[]>((list, part) => {
    if (list.length > 0 && COMPANY_ENDING.test(part)) return [...list.slice(0, -1), `${list[list.length - 1]} ${part}`];
    return [...list, part];
  }, []);
}
