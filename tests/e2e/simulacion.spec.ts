import { expect, test } from "@playwright/test";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { clientChapters } from "@/lib/expediente/client-schema";
import { pendingTexts, TRANSLATIONS_KEY, withTranslations } from "@/lib/ds160/translate";
import { readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { getMissingRequiredFields, isFieldVisible } from "@/lib/visa-engine/mapping";
import { openDossier } from "../helpers/open-dossier";
import { BrowserTraveler } from "../simulation/browser";
import { fillForm } from "../simulation/form";
import { simulateTraveler } from "../simulation/traveler";

const FIRST = Number(process.env.SIMULATED_FIRST ?? 1);
const COUNT = Number(process.env.SIMULATED_BROWSERS ?? 3);

/** Entries compare by what they say, not by the order the page wrote them in. */
function said(id: string, answers: Ds160Answers): string {
  const group = repeatGroup(id);
  if (!group) return String(answers[id] ?? "");
  return JSON.stringify(readEntries(group, answers[id]).map((entry) => group.fields.map((fieldId) => String(entry[fieldId] ?? ""))));
}

for (let seed = FIRST; seed < FIRST + COUNT; seed += 1) {
  test(`simulated traveler ${seed} answers every screen`, async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "Travelers use their phone");
    test.setTimeout(150_000);
    const wanted = simulateTraveler(seed).answers;
    const saved = (await openDossier(page, clientChapters()[0]!.id, {})) as Ds160Answers;
    await new BrowserTraveler(page, wanted, saved).walk();

    expect(getMissingRequiredFields(US_B1B2_DS160_SCHEMA, saved).map((field) => field.id)).toEqual([]);
    const different = US_B1B2_DS160_SCHEMA.fields
      .filter((field) => isFieldVisible(field, wanted) && said(field.id, wanted) !== said(field.id, saved))
      .map((field) => `${field.id}: ${String(wanted[field.id])} / ${String(saved[field.id])}`);
    expect(different).toEqual([]);
    const texts = pendingTexts(US_B1B2_DS160_SCHEMA, saved);
    const answers = { ...saved, [TRANSLATIONS_KEY]: withTranslations(saved, texts, texts) };
    expect(fillForm(buildCeacPages(answers), answers)).toEqual([]);
  });
}
