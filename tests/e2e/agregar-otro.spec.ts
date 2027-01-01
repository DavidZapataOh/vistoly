import { expect, test, type Page } from "@playwright/test";
import { openDossier } from "../helpers/open-dossier";

const JOB = {
  workStatus: "homemaker",
  previouslyEmployed: "yes",
  previousEmployer: "Almacenes Éxito",
  previousEmployerCountry: "COL",
  previousEmployerStreet: "Calle 1",
  previousEmployerCity: "Cali",
  previousEmployerState: "Valle del Cauca",
  previousEmployerPhone: "3001234567",
  previousJobTitle: "Cajera",
  previousSupervisor: "DO_NOT_KNOW",
  previousSupervisorSurnames: "DO_NOT_KNOW",
  previousJobStart: "2022-03-01",
  previousJobEnd: "2024-05-01",
  previousJobDuties: "Atendía la caja",
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const shot = async (page: Page, name: string) => (process.env.SHOT ? (await page.evaluate(() => document.querySelector("nextjs-portal")?.remove()), page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true })) : undefined);

test("another job is asked like the first one and stays in the list", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios?pregunta=otherPreviousJobs", JOB);
  const cards = page.locator(".ex-entry");
  await expect(page.getByRole("heading", { name: "Tus trabajos anteriores" })).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Almacenes Éxito");
  await expect(cards.first()).toContainText("mar 2022 – may 2024");
  await expect(button(page, "Quitar Almacenes Éxito")).toHaveCount(0);

  // Opened by mistake, it leaves nothing behind.
  await button(page, "+ Agregar otro trabajo").click();
  await button(page, "Anterior").click();
  await expect(cards).toHaveCount(1);

  await button(page, "+ Agregar otro trabajo").click();
  await expect(page.getByRole("heading", { name: "Otro trabajo anterior" })).toBeVisible();
  await expect(page.getByLabel("Empresa")).toHaveValue("");
  await page.getByLabel("Empresa").fill("Panadería La Espiga");
  await shot(page, "1-otro");
  await button(page, "Continuar").click();
  await expect(page.locator("#previousJobTitle-error")).toBeVisible();

  // Left halfway, it waits in the list and does not let the traveler go on.
  await button(page, "Anterior").click();
  await expect(cards.nth(1)).toContainText("Faltan datos.");
  await button(page, "Continuar").click();
  await expect(page.locator("#otherPreviousJobs-error")).toContainText("Complétalo o quítalo");
  await button(page, "Editar Panadería La Espiga").click();
  await page.getByLabel("Tu cargo").fill("Vendedora");
  await page.getByLabel("¿Qué hacías?").fill("Vendía pan");
  await page.locator("#previousJobStart").fill("2020-01-01");
  await page.locator("#previousJobEnd").fill("2021-12-01");
  await button(page, "Continuar").click();

  await expect(page.getByRole("heading", { name: "¿Dónde quedaba ese trabajo?" })).toBeVisible();
  await page.getByLabel("Dirección").fill("Carrera 5 # 10-20");
  await page.getByRole("combobox", { name: "Ciudad" }).fill("bogota");
  await page.getByRole("option", { name: "Bogotá, D.C." }).click();
  await page.getByLabel("Teléfono").fill("3009876543");
  await page.getByLabel("No recuerdo a mi jefe").check();
  await button(page, "Guardar").click();

  await expect(cards).toHaveCount(2);
  await expect(page.locator(".ex-entry.pending")).toHaveCount(0);
  await shot(page, "2-lista");
  await expect.poll(() => JSON.parse(String(saved.otherPreviousJobs || "[]"))[0]?.previousSupervisor).toBe("DO_NOT_KNOW");
  expect(JSON.parse(String(saved.otherPreviousJobs))).toMatchObject([{ previousEmployer: "Panadería La Espiga", previousEmployerCity: "Bogotá" }]);

  // Taking out the first one puts the other in its place.
  await button(page, "Quitar Almacenes Éxito").click();
  await button(page, "Sí, quitar").click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Panadería La Espiga");
  await expect.poll(() => saved.previousEmployer).toBe("Panadería La Espiga");
  await button(page, "Continuar").click();
  await expect(page.getByRole("heading", { name: "¿Qué fue lo último que estudiaste?" })).toBeVisible();
});

test("the first one is edited in its own screen", async ({ page }) => {
  await openDossier(page, "trabajo-estudios?pregunta=otherPreviousJobs", JOB);
  await button(page, "Editar Almacenes Éxito").click();
  await expect(page.getByRole("heading", { name: "Tu trabajo anterior" })).toBeVisible();
  await expect(page.getByLabel("Empresa")).toHaveValue("Almacenes Éxito");
});

test("what was written in the old box becomes an entry to complete", async ({ page }) => {
  await openDossier(page, "acompanantes?pregunta=otherCompanions", {
    travelingWithOthers: "yes",
    groupTravel: "no",
    companionName: "Ana",
    companionSurnames: "Ruiz",
    companionRelationship: "friend",
    otherCompanions: "Mi primo Juan",
  });
  const old = page.locator(".ex-entry").nth(1);
  await expect(old).toContainText("Escribiste: “Mi primo Juan”");
  await old.getByRole("button", { name: /Editar/ }).click();
  await page.getByLabel("Nombres").fill("Juan");
  await page.getByLabel("Apellidos").fill("Ruiz");
  await page.getByLabel("¿Qué es tuyo?").selectOption("relative");
  await button(page, "Guardar").click();
  await expect(old).toContainText("Juan Ruiz");
  await expect(old).not.toContainText("Escribiste");
  await expect(button(page, "Quitar Ana Ruiz")).toBeVisible();
  await shot(page, "3-personas");
});
