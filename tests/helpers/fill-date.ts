import type { Page } from "@playwright/test";

/** Month and year, and the day when the date has one. */
export async function fillMonthDate(page: Page, id: string, date: string) {
  const [year, month, day = ""] = date.split("-");
  await page.locator(`#${id}`).selectOption(month!);
  await page.locator(`#${id}-year`).selectOption(year!);
  await page.locator(`#${id}-day`).selectOption(day);
}
