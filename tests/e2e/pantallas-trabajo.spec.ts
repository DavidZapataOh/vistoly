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

test("dates are like the others, and who does not remember the day says so", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios?pregunta=schoolStart", { workStatus: "homemaker", previousJobKind: "homemaker", previouslyEmployed: "no" });
  const start = page.locator("#schoolStart");
  const end = page.locator("#schoolEnd");
  const noDay = page.getByRole("checkbox", { name: "No recuerdo el día. ¿Cuándo empezaste?" });
  const next = page.getByRole("button", { name: "Continuar" });
  // Nobody answers for the traveler.
  await expect(noDay).not.toBeChecked();
  await expect(start).toHaveAttribute("type", "date");
  await page.getByLabel("Colegio, universidad o instituto").fill("SENA");
  await page.getByLabel("¿Qué estudiaste?").fill("Sistemas");
  await end.fill("2019-11-28");
  await next.click();
  await expect(page.locator("#schoolStart-error")).toBeVisible();

  await noDay.check();
  await expect(start).toHaveAttribute("type", "month");
  await start.fill("2018-03");
  if (process.env.SHOT) {
    await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
    await page.screenshot({ path: `${process.env.SHOT}/fechas.png`, fullPage: true });
  }
  await next.click();
  await expect(page.getByRole("heading", { name: "¿Dónde queda?" })).toBeVisible();
  await expect.poll(() => [saved.schoolStart, saved.schoolEnd]).toEqual(["2018-03", "2019-11-28"]);
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(noDay).toBeChecked();
  await noDay.uncheck();
  await expect(start).toHaveAttribute("type", "date");
  await start.fill("2018-03-20");
  // The month stays when the day turns out to be forgotten.
  await noDay.check();
  await expect(start).toHaveValue("2018-03");
});

test("a browser without a month picker gets the month and the year", async ({ page }) => {
  await page.addInitScript(() => {
    const type = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "type")!;
    Object.defineProperty(HTMLInputElement.prototype, "type", { ...type, set(value: string) { type.set!.call(this, value === "month" ? "text" : value); } });
  });
  const saved = await openDossier(page, "trabajo-estudios?pregunta=schoolStart", { workStatus: "homemaker", previousJobKind: "homemaker", previouslyEmployed: "no" });
  await page.getByRole("checkbox", { name: "No recuerdo el día. ¿Cuándo empezaste?" }).check();
  await page.getByLabel("Mes").selectOption("03");
  await page.getByLabel("Año").selectOption("2018");
  await expect(page.getByLabel("Mes")).toHaveValue("03");
  await expect.poll(() => saved.schoolStart).toBe("2018-03");
});
