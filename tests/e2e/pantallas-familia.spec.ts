import { expect, test } from "@playwright/test";
import { openDossier } from "../helpers/open-dossier";

test("a single traveler answers both parents and the relatives", async ({ page }) => {
  const saved = await openDossier(page, "familia", { maritalStatus: "single" });
  await expect(page.getByRole("heading", { name: "Tu papá" })).toBeVisible();
  await page.getByRole("checkbox", { name: "No sé nada de mi papá" }).check();
  await expect(page.locator("#fatherSurnames")).toHaveCount(0);
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "Tu mamá" })).toBeVisible();
  await page.getByLabel("Nombres").fill("Luz");
  await page.getByLabel("Apellidos").fill("Ruiz");
  await page.getByRole("button", { name: "No lo sé" }).click();
  await page.getByRole("checkbox", { name: "Está en Estados Unidos" }).check();
  await page.getByLabel("¿Qué papeles tiene allá?").selectOption("lpr");
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "¿Tienes familia en Estados Unidos, aparte de tus papás?" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#immediateRelativesInUs-error")).toHaveText("Elige una opción.");
  await page.getByRole("button", { name: "No", exact: true }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/trabajo-estudios/);
  expect(saved).toMatchObject({
    fatherSurnames: "DO_NOT_KNOW",
    fatherInUs: "no",
    motherBirthDate: "DO_NOT_KNOW",
    motherStatus: "lpr",
    immediateRelativesInUs: "no",
    otherRelativesInUs: "no",
  });
});

test("a married traveler gets the partner with the usual answers in place", async ({ page }) => {
  const saved = await openDossier(page, "familia?pregunta=spouseSurnames", { maritalStatus: "married" });
  await expect(page.getByRole("heading", { name: "Tu esposo o esposa" })).toBeVisible();
  await page.getByLabel("Nombres").fill("Luis");
  await page.getByLabel("Apellidos").fill("Gomez");
  await page.locator("#spouseBirthDate").fill("1988-02-01");
  await page.getByRole("combobox", { name: "Ciudad donde nació" }).fill("bogota");
  await page.getByRole("option", { name: "Bogotá, D.C." }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Tienes familia en Estados Unidos, aparte de tus papás?" })).toBeVisible();
  expect(saved).toMatchObject({ spouseNationality: "COL", spouseBirthCountry: "COL", spouseSameAddress: "yes" });
});

test("a divorced traveler answers about the former marriage", async ({ page }) => {
  await openDossier(page, "familia?pregunta=marriageDate", { maritalStatus: "divorced" });
  await expect(page.getByRole("heading", { name: "Tu matrimonio anterior" })).toBeVisible();
  await expect(page.getByText("Colombia")).toBeVisible();
});
