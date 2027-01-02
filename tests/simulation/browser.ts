import { MONTH_DATE_FIELDS } from "@/lib/expediente/month-date";
import { fillMonthDate } from "../helpers/fill-date";
import { expect, type Page } from "@playwright/test";
import { COUNTRY_FIELD_IDS } from "@/components/app/country-field";
import { LIST_FIELD_IDS } from "@/components/app/list-field";
import { PLACE_GROUPS } from "@/components/app/place-fields";
import { clientChapters, clientFieldsForChapter } from "@/lib/expediente/client-schema";
import { isParentUnknown, parentForScreen, relativesInUs, RELATIVES_OPTIONS } from "@/lib/expediente/family";
import { optionsFor } from "@/lib/expediente/options";
import { checklistItems, toggleFor, type DossierScreen } from "@/lib/expediente/screens";
import { entryTitle } from "@/lib/expediente/screen-copy";
import { entryFields, repeatUi } from "@/lib/expediente/repeat-screens";
import { US_HISTORY_OPTIONS, usHistory } from "@/lib/expediente/trip";
import { isSupervisorUnknown } from "@/lib/expediente/work";
import { hiddenScreenFields, wizardSteps } from "@/lib/expediente/wizard";
import countries from "@/lib/geo/countries.json";
import divipola from "@/lib/geo/divipola-places.json";
import { cityValueForPlace, placeLabel } from "@/lib/geo/places";
import { entryAnswers, readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers, Ds160AnswerValue, Ds160Field } from "@/lib/visa-engine/ds160/types";
import { DO_NOT_KNOW, DOES_NOT_APPLY } from "@/lib/visa-engine/ds160/validate";

const text = (value: Ds160AnswerValue | undefined) => String(value ?? "");
const countryName = (code: string) => (countries as string[][]).find((item) => item[0] === code)![1]!;

/** Clicks and types the answers of a simulated traveler in the real screens. `saved` is what the page sent to the server. */
export class BrowserTraveler {
  constructor(
    private page: Page,
    private wanted: Ds160Answers,
    private saved: Ds160Answers,
  ) {}

  private async savedAs(id: string) {
    await expect.poll(() => text(this.saved[id]), { message: id, intervals: [100] }).toBe(text(this.wanted[id]));
  }

  private async choose(input: string, query: string, option: string) {
    await this.page.locator(`[id="${input}"]`).fill(query);
    await this.page.getByRole("option", { name: option, exact: true }).click();
  }

  private async place(groupId: string, fields: Ds160Field[]) {
    const { page, wanted } = this;
    const group = PLACE_GROUPS.find((item) => item.id === groupId)!;
    const box = page.locator(".ex-place").filter({ has: page.locator(`[id="${group.cityId}"], [id="${group.streetId}"]`) });
    const country = text(wanted[group.countryId]);
    await expect.poll(() => text(this.saved[group.countryId]), { intervals: [100] }).not.toBe("");
    if (this.saved[group.countryId] !== country) {
      await box.getByRole("button", { name: "Cambiar" }).click();
      await this.choose(`${group.id}-country`, countryName(country), countryName(country));
      await this.savedAs(group.countryId);
    }
    if (country === "COL") {
      const place = divipola.places.find((item) => cityValueForPlace(item) === wanted[group.cityId] && (!group.stateId || item.department === wanted[group.stateId]))!;
      await this.choose(group.cityId, placeLabel(place), placeLabel(place));
    } else {
      await page.locator(`[id="${group.cityId}"]`).fill(text(wanted[group.cityId]));
      if (group.stateId && fields.some((field) => field.id === group.stateId)) {
        if (wanted[group.stateId] === DOES_NOT_APPLY) await box.getByRole("button", { name: "No aplica" }).last().click();
        else await page.locator(`[id="${group.stateId}"]`).fill(text(wanted[group.stateId]));
      }
    }
    await this.savedAs(group.cityId);
    if (group.streetId && fields.some((field) => field.id === group.streetId)) {
      await page.locator(`[id="${group.streetId}"]`).fill(text(wanted[group.streetId]));
      await this.savedAs(group.streetId);
    }
  }

  private async repeat(listId: string) {
    const { page } = this;
    const group = repeatGroup(listId)!;
    for (const [index, entry] of readEntries(group, this.wanted[listId]).entries()) {
      await page.getByRole("button", { name: `+ ${repeatUi(listId).addEs}` }).click();
      // What the page has sent so far for this entry, read like the plain answers.
      const saved = new Proxy({} as Ds160Answers, {
        get: (_, id: string) => readEntries(group, this.saved[listId])[index]?.[id] ?? (group.fields.includes(id) ? undefined : this.saved[id]),
      });
      const wanted = entryAnswers(group, this.wanted, entry);
      const other = new BrowserTraveler(page, wanted, saved);
      const { screens } = repeatUi(listId);
      for (const [part, screen] of screens.entries()) {
        await expect(page.getByRole("heading", { level: 1, name: entryTitle(screen, wanted) })).toBeVisible();
        const fields = entryFields(listId, screen, wanted);
        if (screen.id === "previous-workplace" && wanted.previousJobKind === "employed" && isSupervisorUnknown(wanted)) {
          await page.getByLabel("No recuerdo a mi jefe").check();
          await other.savedAs("previousSupervisor");
        }
        const placed = new Set<string>();
        for (const field of fields) {
          if (hiddenScreenFields(screen.id, wanted).has(field.id)) continue;
          const place = PLACE_GROUPS.find((item) => [item.countryId, item.cityId, item.stateId, item.streetId].includes(field.id));
          if (place ? placed.has(place.id) : text(wanted[field.id]) === "" || text(saved[field.id]) === text(wanted[field.id])) continue;
          if (place) placed.add(place.id);
          await other.answer(screen, field, fields);
        }
        await page.getByRole("button", { name: part + 1 === screens.length ? "Guardar" : "Continuar", exact: true }).click();
      }
      await expect(page.locator(".ex-entry")).toHaveCount(index + 2);
    }
    await expect(page.locator(".ex-entry.pending")).toHaveCount(0);
  }

  private async answer(screen: DossierScreen, field: Ds160Field, fields: Ds160Field[]) {
    const { page, wanted } = this;
    if (field.type === "repeat") return this.repeat(field.id);
    const group = PLACE_GROUPS.find((item) => [item.countryId, item.cityId, item.stateId, item.streetId].includes(field.id));
    if (group) return this.place(group.id, fields);
    const value = wanted[field.id];
    const control = page.locator(`[id="${field.id}"]`);
    const toggle = toggleFor(screen, field.id, { ...this.saved, birthDate: wanted.birthDate ?? null });
    if (toggle) {
      // A box that already shows the answer is saved with Continue.
      if ((await control.isChecked()) === (value === toggle.checked)) return;
      await control.setChecked(value === toggle.checked);
    } else if (value === DO_NOT_KNOW || value === DOES_NOT_APPLY) await page.locator(".ex-field").filter({ has: control }).locator(".ex-dna").click();
    else if (field.type === "checkbox") await control.check();
    else if (LIST_FIELD_IDS.has(field.id)) {
      const list = text(value).split(", ").filter((item) => !text(this.saved[field.id] ?? screen.defaults?.[field.id]).split(", ").includes(item));
      if (list.length === 0) return;
      for (const item of list) {
        await control.fill(field.id === "languages" ? item : countryName(item));
        await page.getByRole("option", { name: field.id === "languages" ? item : countryName(item) }).first().click();
      }
    } else if (COUNTRY_FIELD_IDS.has(field.id)) {
      if (!(await control.isVisible())) await page.locator(".ex-field").filter({ has: control }).getByRole("button", { name: "Cambiar" }).click();
      await this.choose(field.id, countryName(text(value)), countryName(text(value)));
    } else if (field.type === "select" || field.type === "yesno") {
      if ((await control.evaluate((element) => element.tagName)) === "SELECT") await control.selectOption(text(value));
      else {
        const options = optionsFor(field, screen.id, this.saved);
        await control.getByRole("button").nth(options.findIndex((option) => option.value === value)).click();
      }
    } else if (MONTH_DATE_FIELDS.has(field.id)) await fillMonthDate(page, field.id, text(value));
    else if ((await control.evaluate((element) => element.tagName)) === "SELECT") await control.selectOption(text(value));
    else await control.fill(text(value));
    await this.savedAs(field.id);
  }

  private async openScreen(screen: DossierScreen, fields: Ds160Field[]) {
    const { page, wanted } = this;
    if (screen.id === "us-history" || screen.id === "relatives") {
      const [id, options, selected] =
        screen.id === "us-history" ? (["beenToUs", US_HISTORY_OPTIONS, usHistory(wanted)] as const) : (["immediateRelativesInUs", RELATIVES_OPTIONS, relativesInUs(wanted)] as const);
      await page.locator(`[id="${id}"]`).getByRole("button").nth(options.findIndex((option) => option.value === selected)).click();
      await this.savedAs(id);
      if (selected === "been" && wanted.hadUsVisa === "no") {
        await page.getByLabel("Nunca he tenido visa").check();
        await this.savedAs("hadUsVisa");
      }
    }
    const parent = parentForScreen(screen.id);
    if (parent && isParentUnknown(parent, wanted)) {
      await page.getByLabel(/^No sé nada de/).check();
      await this.savedAs(`${parent}GivenNames`);
    }
    if (screen.id === "previous-workplace" && wanted.previousJobKind === "employed" && isSupervisorUnknown(wanted)) {
      await page.getByLabel("No recuerdo a mi jefe").check();
      await this.savedAs("previousSupervisor");
    }
    if (screen.id === "home" && wanted.mailingSame === "no") {
      await page.getByLabel("Esta es también mi dirección de correspondencia").uncheck();
      await this.savedAs("mailingSame");
    }
    if (screen.checklistNone) {
      const items = checklistItems(fields);
      const marked = items.filter((item) => wanted[item.id] === "yes");
      for (const item of marked) await page.locator(`[id="${item.id}"]`).check();
      if (marked.length === 0) await page.getByRole("button", { name: screen.checklistNone }).click();
      // The ones left unmarked are saved with Continue.
      for (const item of marked.length > 0 ? marked : items) await this.savedAs(item.id);
    }
  }

  async walk() {
    const { page, wanted } = this;
    for (const chapter of clientChapters()) {
      await page.waitForURL(new RegExp(`/expediente/${chapter.id}`), { timeout: 15_000 });
      const steps = () => wizardSteps(chapter.id, clientFieldsForChapter(chapter.id, this.saved));
      for (let index = 0; index < steps().length; index += 1) {
        await expect(page.locator(".ex-wizard-mobile-progress")).toHaveText(new RegExp(`${index + 1}/\\d+$`));
        const { screen } = steps()[index]!;
        await expect(page.locator(".ex-screen")).toBeVisible();
        const current = () => steps().find((step) => step.screen.id === screen.id)!.fields;
        await this.openScreen(screen, current());
        const asked = new Set<string>();
        for (;;) {
          const hidden = hiddenScreenFields(screen.id, this.saved);
          const field = current().find(
            (item) => !asked.has(item.id) && !(screen.checklistNone && item.type === "yesno") && !hidden.has(item.id) && text(wanted[item.id]) !== "" && text(this.saved[item.id]) !== text(wanted[item.id]) && !(item.blankDoesNotApply && wanted[item.id] === DOES_NOT_APPLY),
          );
          if (!field) break;
          asked.add(field.id);
          await this.answer(screen, field, current());
        }
        await page.getByRole("button", { name: "Continuar" }).click();
        await Promise.race([
          page.waitForURL((url) => !url.pathname.endsWith(chapter.id)),
          expect(page.locator(".ex-wizard-mobile-progress")).not.toHaveText(new RegExp(` ${index + 1}/\\d+$`)),
        ]).catch(async () => {
          throw new Error(`${screen.id} does not go on: ${(await page.locator(".ex-field-error").allTextContents()).join(" | ")}`);
        });
      }
    }
    await page.waitForURL(/\/expediente\/revision/);
  }
}
