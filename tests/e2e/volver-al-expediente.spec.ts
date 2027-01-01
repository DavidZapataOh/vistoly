import { expect, test } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

const enter = { name: "Entrar", exact: true };

test("someone signed in goes back to the dossier from the home page", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", enter).click();
  await expect(page).toHaveURL(/\/expediente$/, { timeout: 15_000 });
});

test("someone signed out is asked for the email and keeps the destination", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", enter).click();
  await expect(page).toHaveURL(/\/cuenta\?next=%2Fexpediente$/, { timeout: 15_000 });
  await expect(page.getByLabel(/correo/i).first()).toBeVisible();
});

test("the header fits a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", enter)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("banner").getByRole("link", { name: /^Diagnóstico/ })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
