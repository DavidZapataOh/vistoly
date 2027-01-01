import { expect, test } from "@playwright/test";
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
  await expect(page.getByRole("checkbox")).toHaveCount(5);
  for (const box of (await page.getByRole("checkbox").all()).slice(0, 4)) await box.check();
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
  await page.getByRole("checkbox", { name: /Todavía no la tengo/ }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/revision/);
  expect(saved).toMatchObject({ photoLater: "yes" });
  await page.reload();
  const photo = page.locator(".ex-review-card").filter({ hasText: "Foto" });
  await expect(photo).toContainText("La haces después");
  await expect(photo.getByRole("link", { name: "Completar" })).toHaveCount(0);
});
