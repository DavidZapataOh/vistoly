import { expect, test, type Page } from "@playwright/test";
import { fillMonthDate } from "../helpers/fill-date";
import { openDossier } from "../helpers/open-dossier";

const JOB = {
  workStatus: "homemaker",
  previouslyEmployed: "yes",
  previousJobKind: "employed",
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
  await expect(page.getByRole("heading", { name: "A lo que te dedicaste antes" })).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Almacenes Éxito");
  await expect(cards.first()).toContainText("mar 2022 – may 2024");
  await expect(button(page, "Quitar Almacenes Éxito")).toHaveCount(0);

  // Opened by mistake, it leaves nothing behind.
  await button(page, "+ Agregar algo más").click();
  await button(page, "Anterior").click();
  await expect(cards).toHaveCount(1);

  await button(page, "+ Agregar algo más").click();
  await expect(page.getByRole("heading", { name: "¿Qué más hacías?" })).toBeVisible();
  await expect(page.locator("#previousEmployer")).toHaveCount(0);
  await button(page, "Tuve un empleo").click();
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
  await fillMonthDate(page, "previousJobStart", "2020-01-01");
  await fillMonthDate(page, "previousJobEnd", "2021-12-01");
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
  await expect(page.getByRole("heading", { name: "Tu empleo anterior" })).toBeVisible();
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

test("someone who had a business is never asked for a boss or a position", async ({ page }) => {
  const home = { homeCountry: "COL", homeStreet: "Calle 9", homeCity: "Cali", homeState: "Valle del Cauca", primaryPhone: "3001112233" };
  const saved = await openDossier(page, "trabajo-estudios?pregunta=previouslyEmployed", { ...home, workStatus: "student" });
  await expect(page.getByRole("heading", { name: "¿Qué hacías antes, en los últimos 5 años?" })).toBeVisible();
  await expect(button(page, "Tuve un negocio")).toBeVisible();
  await shot(page, "1-antes");
  await button(page, "Continuar").click();
  await expect(page.locator("#previousJobKind-error")).toBeVisible();
  await button(page, "Tuve un negocio").click();
  await button(page, "Continuar").click();
  await expect(page.getByRole("heading", { name: "El negocio que tenías" })).toBeVisible();

  const answerBusiness = async (name: string) => {
    await expect(page.getByText(/cargo|Empresa/)).toHaveCount(0);
    await page.getByLabel("Nombre de tu negocio").fill(name);
    await page.getByLabel("¿Qué hacías en tu negocio?").fill("Vendía comida");
    await fillMonthDate(page, "previousJobStart", "2021-01");
    await fillMonthDate(page, "previousJobEnd", "2023-01");
  };
  await answerBusiness("Comidas Ana");
  await shot(page, "2-negocio");
  await button(page, "Continuar").click();
  await expect(page.getByRole("heading", { name: "¿Dónde quedaba tu negocio?" })).toBeVisible();
  await expect(page.getByText(/jefe/)).toHaveCount(0);
  await page.getByLabel("Trabajaba desde la casa donde vivo hoy").check();
  await expect(page.locator("#previousEmployerStreet")).toHaveCount(0);
  await button(page, "Continuar").click();
  await expect(page.locator(".ex-entry")).toContainText("Negocio propio");

  // The next one asks the same way.
  await button(page, "+ Agregar algo más").click();
  await expect(button(page, "Solo estudié")).toHaveCount(0);
  await button(page, "Tuve un negocio").click();
  await answerBusiness("Arepas Ana");
  await button(page, "Continuar").click();
  await expect(page.getByText(/jefe/)).toHaveCount(0);
  await page.getByLabel("Trabajaba desde la casa donde vivo hoy").check();
  await button(page, "Guardar").click();
  await expect(page.locator(".ex-entry")).toHaveCount(2);
  await expect(page.locator(".ex-entry.pending")).toHaveCount(0);
  await shot(page, "3-negocios");
  await expect.poll(() => JSON.parse(String(saved.otherPreviousJobs || "[]"))[0]?.previousEmployerStreet).toBe("Calle 9");
  expect(saved.previousEmployerPhone).toBe("3001112233");
});

test("someone who did not work before goes straight to their studies", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios?pregunta=previousJobKind", { workStatus: "business" });
  await button(page, "Solo me dediqué al hogar").click();
  await button(page, "Continuar").click();
  await expect(page.getByRole("heading", { name: "¿Qué fue lo último que estudiaste?" })).toBeVisible();
  await expect.poll(() => saved.previouslyEmployed).toBe("no");
});

test("someone who travels with several people knows it from the start and adds them all", async ({ page }) => {
  const saved = await openDossier(page, "acompanantes?pregunta=travelingWithOthers", {});
  const lead = page.getByText("Empieza con una persona. Si van más, las agregas en la siguiente pantalla.");
  await expect(lead).toHaveCount(0);
  await button(page, "Sí").click();
  await expect(lead).toBeVisible();
  await shot(page, "1-acompanantes");
  const person = async (name: string, relation: string) => {
    await page.getByLabel("Nombres").fill(name);
    await page.getByLabel("Apellidos").fill("Ruiz");
    await page.getByLabel("¿Qué es tuyo?").selectOption(relation);
  };
  await person("Ana", "friend");
  await button(page, "Continuar").click();
  for (const name of ["Juan", "Marta"]) {
    await button(page, "+ Agregar otra persona").click();
    // The next one is already one of several.
    await expect(lead).toHaveCount(0);
    await person(name, "relative");
    await button(page, "Guardar").click();
  }
  await expect(page.locator(".ex-entry")).toHaveCount(3);
  await shot(page, "2-acompanantes");
  await expect.poll(() => JSON.parse(String(saved.otherCompanions || "[]")).length).toBe(2);
});
