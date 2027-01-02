import { expect, test } from "@playwright/test";
import { completeDs160Answers } from "../helpers/complete-ds160";
import { openDossier } from "../helpers/open-dossier";

test("someone without any case confirms each list and the photo", async ({ page }) => {
  const saved = await openDossier(page, "antecedentes", {});
  const next = page.getByRole("button", { name: "Continuar" });
  await next.click();
  await expect(page.locator("#checklist-error")).toHaveText("Marca lo que sea tu caso o elige “Nada de esto”.");
  const titles = [
    "¿Algo de esto es tu caso?",
    "Tu salud",
    "Problemas con la justicia",
    "Grupos armados y terrorismo",
    "Violencia y abusos",
    "Problemas con migración",
    "Otros casos en Estados Unidos",
  ];
  for (const [index, name] of titles.entries()) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await page.getByRole("button", { name: index === 0 ? "Nada de esto" : "Ninguna me aplica" }).click();
    await next.click();
  }
  await expect(page).toHaveURL(/foto/);
  // Nobody answers for the traveler, and what the photo needs is asked only to who has it.
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await next.click();
  await expect(page.locator("#photoLater-error")).toHaveText("Elige una opción.");
  await page.getByRole("button", { name: "Sí, ya la tengo" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(4);
  await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/foto.png`, fullPage: true });
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await next.click();
  await expect(page).toHaveURL(/revision/);
  expect(saved).toMatchObject({ usedOtherName: "no", drugAbuse: "no", torture: "no", publicSchool: "no", photoRecent: true });
});

test("a case opens its follow-up and answers the rest", async ({ page }) => {
  const saved = await openDossier(page, "antecedentes?pregunta=arrested", {});
  const box = page.getByRole("checkbox", { name: /Me han arrestado/ });
  await page.getByRole("button", { name: "Ninguna me aplica" }).click();
  await box.check();
  await expect(page.getByRole("button", { name: "Ninguna me aplica" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#arrestedExplain-error")).toHaveText("Completa este dato.");
  await page.getByLabel("¿Qué pasó?").fill("Una pelea en 2010");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Grupos armados y terrorismo" })).toBeVisible();
  expect(saved).toMatchObject({ arrested: "yes", arrestedExplain: "Una pelea en 2010", moneyLaundering: "no" });
});

test("military service asks for the details the form needs", async ({ page }) => {
  await openDossier(page, "antecedentes", {});
  await page.getByRole("checkbox", { name: "Presté o presto servicio en las fuerzas militares" }).check();
  await page.getByLabel("¿En qué fuerza?").selectOption("army");
  await page.getByLabel("Rango").fill("Soldado");
  await page.getByLabel("¿Qué hacías?").fill("Infantería");
  await page.locator("#militaryStart").fill("2012-01-01");
  await page.locator("#militaryEnd").fill("2011-01-01");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#militaryEnd-error")).toContainText("después");
  await page.locator("#militaryEnd").fill("2013-01-01");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Tu servicio militar" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Tu salud" })).toBeVisible();
});

test("the photo can wait", async ({ page }) => {
  const saved = await openDossier(page, "foto", {});
  await page.getByRole("button", { name: "Todavía no, la hago después" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/revision/);
  expect(saved).toMatchObject({ photoLater: "yes" });
  await page.reload();
  const photo = page.locator(".ex-review-card").filter({ hasText: "Foto" });
  await expect(photo).toContainText("La haces después");
  await expect(photo.getByRole("link", { name: "Completar" })).toHaveCount(0);
  // The boxes of the DS-160 are more than what the traveler saw, so they are not counted.
  await expect(page.locator(".ex-review-card").filter({ hasText: /\d+\/\d+/ })).toHaveCount(0);
  await page.goto("/expediente");
  await expect(page.locator(".ex-chapter").first()).toBeVisible();
  await expect(page.locator(".ex-chapter").filter({ hasText: /\d+\/\d+/ })).toHaveCount(0);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/inicio.png`, fullPage: true });
});

test("a finished dossier says complete, without counting boxes", async ({ page }) => {
  const answers = completeDs160Answers({ photoLater: "yes" }) as Record<string, string>;
  await openDossier(page, "revision", answers);
  const cards = page.locator(".ex-review-card");
  await expect(cards.filter({ hasText: "Completo" })).toHaveCount(9);
  await expect(cards.filter({ hasText: /\d+\/\d+/ })).toHaveCount(0);
  await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/revision.png`, fullPage: true });
});
