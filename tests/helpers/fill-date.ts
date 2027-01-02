import type { Page } from "@playwright/test";

/** The whole date, or only its month when the person does not remember the day. */
export async function fillMonthDate(page: Page, id: string, date: string) {
  const field = page.locator(".ex-field").filter({ has: page.locator(`#${id}`) });
  await field.getByRole("checkbox").setChecked(date.length === 7);
  await page.locator(`#${id}`).fill(date);
}
