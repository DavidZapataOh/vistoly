import { boxRule } from "@/lib/ds160/limits";
import { readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160AnswerValue, Ds160Answers, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import {
  BEFORE_TODAY_FIELDS,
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
  const group = repeatGroup(field.id);
  if (group && readEntries(group, value).length > group.max) return `En el DS-160 solo caben ${group.max + 1}. Quita lo más antiguo.`;
  if (field.type === "repeat") return "Hay algo sin terminar. Complétalo o quítalo.";
  const typed = typeof value === "string" ? value.trim() : "";
  if (typed.length > Math.min(field.maxLength || MAX_ANSWER_LENGTH, MAX_ANSWER_LENGTH)) return "Está muy largo. Cuéntalo más corto.";
  if (tooLongFor(field.id, typed)) {
    const rule = boxRule(field.id);
    return rule ? `En el DS-160 caben ${rule.max} letras. Escríbelo más corto.` : "No cabe en el DS-160. Escríbelo más corto.";
  }
  if ((field.type === "email" || field.id === "otherEmails") && typed) return field.id === "otherEmails" ? "Revisa el correo. Si son varios, sepáralos con coma." : "Revisa el correo.";
  if (field.type === "date" && typeof value === "string" && value.trim()) {
    if (field.id === "birthDate" && value.trim() > bogotaIsoDate()) {
      return "La fecha de nacimiento no puede ser futura.";
    }
    if (BEFORE_TODAY_FIELDS.has(field.id) && /^(19|20)\d/.test(value.trim())) {
      return field.id === "schoolEnd" ? "El DS-160 pide una fecha que ya pasó. Si todavía estudias ahí, pon la de ayer." : "El DS-160 pide una fecha que ya pasó. Si fue hoy, pon la de ayer.";
    }
    return /^(18[5-9]|19|20)\d/.test(value.trim()) && value.trim() > bogotaIsoDate() ? "Esta fecha no puede ser futura." : "Revisa la fecha.";
  }
  if (field.id === "lastStayDays" && value !== undefined && value !== null && value !== "") return "Escribe un número entero, desde 1.";
  if (field.id === "stayLengthDays" && value !== undefined && value !== null && value !== "") return "Escribe un número de días entre 1 y 999.";
  if (field.id === "nationalId" && typed) return "Revisa el número.";
  if (field.id === "visaNumber" && typed) return "Son 8 letras y números. Está en rojo, abajo a la derecha de la visa.";
  if (/^(otherPassportNumber|lostPassportNumber|usDriverLicenseNumber)$/.test(field.id) && typed) return "Revisa el número.";
  if (/^social(Instagram|TikTok|X)$/.test(field.id) && typed) return "Escribe tu usuario, sin espacios.";
  if (field.id === "socialOther" && typed) return "Escribe la red y tu usuario, como LinkedIn anaperez.";
  if (field.id === "givenNames" && !typed) return "Completa este dato. Si tu pasaporte no trae nombres, escribe FNU.";
  if (field.id === "passportNumber" && typeof value === "string" && value.trim()) return "Revisa el número de pasaporte.";
  if ((field.type === "tel" || field.id === "otherPhones") && typed) return field.id === "otherPhones" ? "Revisa el teléfono. Si son varios, sepáralos con coma." : "Revisa el teléfono.";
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
