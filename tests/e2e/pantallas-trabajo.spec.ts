import { expect, test } from "@playwright/test";
import { fillMonthDate } from "../helpers/fill-date";
import { openDossier } from "../helpers/open-dossier";

const HOME = { homeCountry: "COL", homeStreet: "Calle 1", homeCity: "Cali", homeState: "Valle del Cauca", primaryPhone: "3001234567" };

test("someone who works from home answers the whole section", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios", HOME, "titular", { workStatus: "freelance", occupation: "freelance" });
  const next = page.getByRole("button", { name: "Continuar" });
  await expect(page.getByRole("button", { name: "Trabajo por mi cuenta" })).toHaveAttribute("aria-pressed", "true");
  await next.click();

  await expect(page.getByRole("heading", { name: "¿En qué trabajas?" })).toBeVisible();
  await page.getByLabel("Área").selectOption("computer");
  await page.getByLabel("¿De qué trabajas?").fill("Programadora");
  await page.getByLabel("¿Qué haces en tu trabajo?").fill("Hago páginas web");
  await fillMonthDate(page, "jobStartDate", "2020-01-01");
  await next.click();
  await expect(page.locator("#monthlyIncome-error")).toHaveText("Completa este dato.");
  const income = page.getByLabel("¿Cuánto ganas al mes, en pesos?");
  await income.pressSequentially("4000000");
  await expect(income).toHaveValue("4.000.000");
  // A digit added at the start keeps the cursor beside it, and deleting works across a dot.
  await income.press("Home");
  await income.pressSequentially("12");
  await expect(income).toHaveValue("124.000.000");
  await income.press("Backspace");
  await income.press("Backspace");
  await expect(income).toHaveValue("4.000.000");
  await expect.poll(() => saved.monthlyIncome).toBe(4000000);
  await next.click();

  await expect(page.getByRole("heading", { name: "¿Dónde trabajas?" })).toBeVisible();
  await page.getByLabel("¿Con qué nombre trabajas?").fill("Ana Web");
  await page.getByRole("checkbox", { name: "Trabajo desde mi casa" }).check();
  await expect(page.locator("#employerStreet")).toHaveCount(0);
  await next.click();

  await expect(page.getByRole("heading", { name: "¿Qué hacías antes, en los últimos 5 años?" })).toBeVisible();
  await page.getByRole("button", { name: "Solo estudié" }).click();
  await next.click();

  await expect(page.getByRole("heading", { name: "¿Qué fue lo último que estudiaste?" })).toBeVisible();
  await page.getByLabel("Colegio, universidad o instituto").fill("SENA");
  await page.getByLabel("¿Qué estudiaste?").fill("Sistemas");
  await fillMonthDate(page, "schoolStart", "2018-01-01");
  await fillMonthDate(page, "schoolEnd", "2017-01-01");
  await next.click();
  await expect(page.locator("#schoolEnd-error")).toContainText("después");
  await fillMonthDate(page, "schoolEnd", "2019-12-01");
  await next.click();

  await expect(page.getByRole("heading", { name: "¿Dónde queda?" })).toBeVisible();
  await page.getByLabel("Dirección").fill("Calle 5");
  await page.getByRole("combobox", { name: "Ciudad" }).fill("bogota");
  await page.getByRole("option", { name: "Bogotá, D.C." }).click();
  await next.click();

  await expect(page.getByRole("heading", { name: "Lo que has estudiado" })).toBeVisible();
  await expect(page.locator(".ex-entry")).toContainText("SENA");
  await next.click();

  await expect(page.getByRole("heading", { name: "Tus viajes y tus idiomas" })).toBeVisible();
  await next.click();
  await expect(page.locator("#countriesVisited-error")).toContainText("Agrega un país");
  await page.getByRole("combobox", { name: /A qué países/ }).fill("espa");
  await page.getByRole("option", { name: "España" }).click();
  await expect(page.getByRole("button", { name: "Quitar España" })).toBeVisible();
  await page.getByRole("combobox", { name: /Qué idiomas/ }).fill("ingl");
  await page.getByRole("option", { name: "Inglés" }).click();
  await next.click();
  await expect(page).toHaveURL(/antecedentes/);
  expect(saved).toMatchObject({
    employerStreet: "Calle 1",
    employerPhone: "3001234567",
    attendedSchool: "yes",
    traveledAbroad: "yes",
    countriesVisited: "ESP",
    languages: "Español, Inglés",
  });
});

test("a pensioner skips the current job", async ({ page }) => {
  await openDossier(page, "trabajo-estudios", { occupation: "student_other" });
  await page.getByRole("button", { name: "Recibo pensión" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Qué hacías antes, en los últimos 5 años?" })).toBeVisible();
});

test("someone without studies or trips leaves both out", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios?pregunta=schoolName", { workStatus: "homemaker" });
  await page.getByRole("checkbox", { name: "No estudié bachillerato" }).check();
  await expect(page.locator("#schoolName")).toHaveCount(0);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("checkbox", { name: "No he salido de Colombia" }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/antecedentes/);
  expect(saved).toMatchObject({ attendedSchool: "no", traveledAbroad: "no", languages: "Español" });
});

test("the month and the year are enough, and the day is optional", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios?pregunta=schoolStart", { workStatus: "homemaker", previousJobKind: "homemaker", previouslyEmployed: "no" });
  const start = page.getByRole("group", { name: "¿Cuándo empezaste?" });
  const end = page.getByRole("group", { name: "¿Cuándo terminaste?" });
  await expect(start.getByLabel("Día")).toHaveValue("");
  await page.getByLabel("Colegio, universidad o instituto").fill("SENA");
  await page.getByLabel("¿Qué estudiaste?").fill("Sistemas");

  // A month without a year is not an answer, and it is not lost either.
  await start.getByLabel("Mes").selectOption("03");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#schoolStart-error")).toBeVisible();
  await expect(start.getByLabel("Mes")).toHaveValue("03");
  await start.getByLabel("Año").selectOption("2018");
  await end.getByLabel("Mes").selectOption("03");
  await end.getByLabel("Año").selectOption("2019");
  await end.getByLabel("Día").selectOption("31");
  if (process.env.SHOT) {
    await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
    await page.screenshot({ path: `${process.env.SHOT}/fechas.png`, fullPage: true });
  }
  // February has no day 31, so the day is asked again.
  await end.getByLabel("Mes").selectOption("02");
  await expect(end.getByLabel("Día")).toHaveValue("");
  await expect.poll(() => saved.schoolEnd).toBe("2019-02");
  await end.getByLabel("Día").selectOption("28");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde queda?" })).toBeVisible();
  await expect.poll(() => [saved.schoolStart, saved.schoolEnd]).toEqual(["2018-03", "2019-02-28"]);
});
