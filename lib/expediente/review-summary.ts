export function missingDataCopy(count: number): string {
  if (count === 1) return "Falta 1 dato";
  return `Faltan ${count} datos`;
}

export function invalidDataCopy(count: number): string {
  if (count === 1) return "1 dato con formato incorrecto";
  return `${count} datos con formato incorrecto`;
}

export function reviewIssueCopy(missing: number, invalid: number): string {
  const parts: string[] = [];
  if (missing > 0) parts.push(missingDataCopy(missing));
  if (invalid > 0) parts.push(invalidDataCopy(invalid));
  return parts.join(". ");
}

export function reviewSectionCopy(missing: number, invalid: number, sections: number): string {
  if (missing === 0 && invalid === 0) return "Todas las secciones están completas";
  const sectionLabel = sections === 1 ? "1 sección" : `${sections} secciones`;
  if (missing > 0 && invalid === 0) return `${missingDataCopy(missing)} en ${sectionLabel}`;
  if (missing === 0) return `${invalidDataCopy(invalid)} en ${sectionLabel}`;
  return `${reviewIssueCopy(missing, invalid)} en ${sectionLabel}`;
}
