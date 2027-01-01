import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { pendingTexts, TRANSLATIONS_KEY, withTranslations } from "@/lib/ds160/translate";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { fillForm } from "./form";
import { nonsense, type SeenScreen } from "./sense";

/** The guide of a finished dossier, with its texts already translated. */
export function guideOf(answers: Ds160Answers) {
  const texts = pendingTexts(US_B1B2_DS160_SCHEMA, answers);
  const translated = { ...answers, [TRANSLATIONS_KEY]: withTranslations(answers, texts, texts) };
  return { pages: buildCeacPages(translated), translated };
}

/** Everything that can go wrong for somebody who finished. */
export function problemsOf(result: { answers: Ds160Answers; stuck: string[]; rejected: Array<{ id: string; value: unknown }>; seen: SeenScreen[] }): string[] {
  const { pages, translated } = guideOf(result.answers);
  return [
    ...nonsense(result.seen).map((item) => `nonsense ${item}`),
    ...result.stuck.map((item) => `stuck ${item}`),
    ...result.rejected.map((item) => `rejected ${item.id}: ${String(item.value)}`),
    ...fillForm(pages, translated).map((item) => `${item.code} ${item.box}: ${item.value}`),
  ];
}
