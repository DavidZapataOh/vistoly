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
