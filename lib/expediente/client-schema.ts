import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers, Ds160Chapter, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { computeChapterProgress, isFieldVisible } from "@/lib/visa-engine/mapping";

export const CLIENT_DS160_SCHEMA = US_B1B2_DS160_SCHEMA;

const NON_LATIN = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;

/** Fields with an assumed answer stay hidden, except when the typed name needs its native alphabet. */
function isAsked(field: Ds160Field, answers: Ds160Answers): boolean {
  if (field.assumed === undefined) return true;
  return (field.askIfNonLatin ?? []).some((id) => NON_LATIN.test(String(answers[id] ?? "")));
}

export function clientChapters(): Ds160Chapter[] {
  return CLIENT_DS160_SCHEMA.chapters;
}

export function clientFieldsForChapter(chapterId: string, answers: Ds160Answers): Ds160Field[] {
  return CLIENT_DS160_SCHEMA.fields.filter(
    (field) => field.chapter === chapterId && isAsked(field, answers) && isFieldVisible(field, answers),
  );
}

export function clientProgress(answers: Ds160Answers) {
  return computeChapterProgress(CLIENT_DS160_SCHEMA, answers);
}

export function chapterStatus(
  chapterId: string,
  answers: Ds160Answers,
  currentId?: string,
): "done" | "current" | "review" | "pending" {
  const progress = clientProgress(answers).chapters[chapterId];
  if (progress && progress.total > 0 && progress.done === progress.total) return "done";
  if (chapterId === currentId) return "current";
  if (progress && progress.done > 0) return "current";
  return "pending";
}
