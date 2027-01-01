import { partnerTitle, separatedLabels, separatedTitle } from "@/lib/expediente/family";
import type { DossierScreen } from "@/lib/expediente/screens";
import { tripLabels, tripTitle } from "@/lib/expediente/trip";
import { workHints, workLabels, workNote, workTitle } from "@/lib/expediente/work";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

/** What a screen says to this traveler. The same question reads differently for a student, an owner or a widower. */
export function screenTitle(screen: DossierScreen, answers: Ds160Answers): string {
  if (screen.id === "partner") return partnerTitle(answers);
  return (
    workTitle(screen.id, answers) ?? tripTitle(screen.id, answers) ?? separatedTitle(screen.id, answers) ?? screen.titleEs
  );
}

/** Title while another entry of a list is written. Only the kind of job changes it. */
export function entryTitle(screen: DossierScreen, answers: Ds160Answers): string {
  return (screen.id === "previous-workplace" ? workTitle(screen.id, answers) : null) ?? screen.titleEs;
}

export function screenNote(screen: DossierScreen, answers: Ds160Answers): string | undefined {
  return workNote(screen.id, answers) ?? screen.noteEs;
}

export function screenLabels(screen: DossierScreen, answers: Ds160Answers): Record<string, string> {
  const toggles = Object.fromEntries(Object.entries(screen.toggles ?? {}).map(([id, toggle]) => [id, toggle.labelEs]));
  return { ...toggles, ...screen.labels, ...workLabels(answers), ...tripLabels(answers), ...separatedLabels(answers) };
}

export function screenHints(screen: DossierScreen, answers: Ds160Answers): Record<string, string> {
  return { ...screen.hints, ...workHints(answers) };
}
