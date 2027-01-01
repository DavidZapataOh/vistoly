import { boxRule } from "@/lib/ds160/limits";
import type { Ds160AnswerValue, Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import {
  DOES_NOT_APPLY,
  DO_NOT_KNOW,
  isAnswerValid,
  isDoNotKnowValue,
  isDoesNotApplyValue,
  MAX_ANSWER_LENGTH,
  mustAnswerField,
  tooLongFor,
} from "@/lib/visa-engine/ds160/validate";

export { DOES_NOT_APPLY, DO_NOT_KNOW };

export function isDoesNotApply(value: Ds160AnswerValue | undefined): boolean {
  return isDoesNotApplyValue(value) || isDoNotKnowValue(value);
}

function isBlank(value: Ds160AnswerValue | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "boolean") return value !== true;
  if (typeof value === "number") return !Number.isFinite(value);
  return value.trim().length === 0;
}

/** True when the stored value is a complete, well-formed answer for this field. */
export function isValidAnswer(field: Ds160Field, value: Ds160AnswerValue | undefined): boolean {
  if (isDoesNotApplyValue(value) && field.doesNotApply !== true && field.doesNotKnow !== true) return false;
  if (isDoNotKnowValue(value) && field.doesNotKnow !== true) return false;
  return isAnswerValid(field, value);
}

export function fieldIssue(field: Ds160Field, value: Ds160AnswerValue | undefined): string | null {
  if (isValidAnswer(field, value)) return null;
  if ((field.doesNotApply || field.doesNotKnow) && isBlank(value)) {
    return field.doesNotKnow ? "Completa este dato o elige No lo sé." : `Completa este dato o elige ${field.doesNotApplyEs ?? "No aplica"}.`;
  }
  if (field.type === "repeat") return "Hay algo sin terminar. Complétalo o quítalo.";
  const typed = typeof value === "string" ? value.trim() : "";
  if (typed.length > Math.min(field.maxLength || MAX_ANSWER_LENGTH, MAX_ANSWER_LENGTH)) return "Está muy largo. Cuéntalo más corto.";
  if (tooLongFor(field.id, typed)) {
    const rule = boxRule(field.id);
    return rule ? `En el DS-160 caben ${rule.max} letras. Escríbelo más corto.` : "No cabe en el DS-160. Escríbelo más corto.";
  }
  if ((field.type === "email" || field.id === "otherEmails") && typed) return "Revisa el correo.";
  if (field.type === "date" && typeof value === "string" && value.trim()) {
    if (field.id === "birthDate" && value.trim() > new Date().toISOString().slice(0, 10)) {
      return "La fecha de nacimiento no puede ser futura.";
    }
    if (field.id === "schoolEnd" && /^(19|20)\d/.test(value.trim())) return "El DS-160 pide una fecha que ya pasó. Si todavía estudias ahí, pon la de ayer.";
    return /^(18[5-9]|19|20)\d/.test(value.trim()) && value.trim() > new Date().toISOString().slice(0, 10) ? "Esta fecha no puede ser futura." : "Revisa la fecha.";
  }
  if (field.id === "passportNumber" && typeof value === "string" && value.trim()) return "Revisa el número de pasaporte.";
  if ((field.type === "tel" || field.id === "otherPhones") && typed) return "Revisa el teléfono.";
  if (/Postal$/.test(field.id) && typed) return "Revisa el código postal.";
  if (field.id === "visaLostYear" && typed) return "Revisa el año.";
  if ((field.id === "usSsn" || field.id === "usTaxId") && typed) return "Este número tiene 9 dígitos.";
  if ((field.type === "text" || field.type === "textarea") && typed) return "Escríbelo con letras de la A a la Z.";
  if (field.type === "checkbox") return "Marca esta casilla para continuar.";
  if (field.type === "yesno" || field.type === "select") return "Elige una opción.";
  return "Completa este dato.";
}

export function stepIssues(fields: Ds160Field[], answers: Ds160Answers): Array<{ id: string; message: string }> {
  const issues: Array<{ id: string; message: string }> = [];
  for (const field of fields) {
    if (!mustAnswerField(field)) {
      if (!isBlank(answers[field.id]) && !isValidAnswer(field, answers[field.id])) {
        const message = fieldIssue(field, answers[field.id]);
        if (message) issues.push({ id: field.id, message });
      }
      continue;
    }
    const message = fieldIssue(field, answers[field.id]);
    if (message) issues.push({ id: field.id, message });
  }
  return issues;
}
