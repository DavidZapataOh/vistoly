import { partnerTitle } from "@/lib/expediente/family";
import { ageOf } from "@/lib/expediente/options";
import { toggleFor, type DossierScreen } from "@/lib/expediente/screens";
import { tripLabels, tripTitle } from "@/lib/expediente/trip";
import { workHints, workLabels, workNote, workTitle } from "@/lib/expediente/work";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

/** What a screen says to this traveler. The same question reads differently for a student, an owner or a widower. */
export function screenTitle(screen: DossierScreen, answers: Ds160Answers): string {
  if (screen.id === "partner") return partnerTitle(answers);
  if (screen.id === "identity" && isMinor(answers)) return "Tu documento de identidad";
  return workTitle(screen.id, answers) ?? tripTitle(screen.id, answers) ?? screen.titleEs;
}

function isMinor(answers: Ds160Answers): boolean {
  const age = ageOf(answers);
  return age !== null && age < 18;
}

/** Title while another entry of a list is written. Only the kind of job changes it. */
export function entryTitle(screen: DossierScreen, answers: Ds160Answers): string {
  return (screen.id === "previous-workplace" ? workTitle(screen.id, answers) : null) ?? screen.titleEs;
}

export function screenNote(screen: DossierScreen, answers: Ds160Answers): string | undefined {
  return workNote(screen.id, answers) ?? screen.noteEs;
}

export function screenLabels(screen: DossierScreen, answers: Ds160Answers): Record<string, string> {
  const toggles = Object.fromEntries(Object.keys(screen.toggles ?? {}).map((id) => [id, toggleFor(screen, id, answers)!.labelEs]));
  return { ...toggles, ...screen.labels, ...workLabels(answers), ...tripLabels(answers), ...(isMinor(answers) ? { nationalId: "Número de la tarjeta de identidad o del registro civil" } : {}) };
}

export function screenHints(screen: DossierScreen, answers: Ds160Answers): Record<string, string> {
  return { ...screen.hints, ...workHints(answers) };
}
