import { expect, test } from "@playwright/test";
import { openDossier } from "../helpers/open-dossier";

const SCANNED = {
  tripPurpose: "tourism",
  payer: "self",
  stayLengthDays: 12,
  travelingWithOthers: "no",
  hadUsVisa: "no",
  visaRefused: "no",
};

test("the trip goes from what the diagnosis knows to the hotel", async ({ page }) => {
  const saved = await openDossier(page, "plan-viaje", {}, "titular", SCANNED);
  await expect(page.getByRole("heading", { name: "Esto nos contaste de tu viaje" })).toBeVisible();
  await page.getByRole("button", { name: "Está bien" }).click();

  await expect(page.getByRole("heading", { name: "¿Cuándo quieres viajar?" })).toBeVisible();
  await page.locator("#arrivalDate").fill("2027-06-15");
  await expect(page.getByText("Regresas el 27 jun 2027")).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "¿Dónde te vas a quedar?" })).toBeVisible();
  expect(saved).toMatchObject({ tripEndDate: "2027-06-27", specificPlans: "no" });
  await expect(page.locator("#usStreet")).toHaveCount(0);
  await page.getByRole("button", { name: "En un hotel o alojamiento" }).click();
  await page.getByLabel("Nombre del hotel").fill("Hotel Sol");
  await page.getByLabel("Dirección").fill("100 Ocean Dr");
  await page.getByLabel("Ciudad").fill("Miami");
  await page.getByLabel("Estado").selectOption("FL");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/acompanantes/);
});

test("tickets ask for the real return date and it must come after the arrival", async ({ page }) => {
  const saved = await openDossier(page, "plan-viaje?pregunta=arrivalDate", { ...SCANNED, arrivalDate: "2027-06-15", tripEndDate: "2027-06-27" });
  await page.getByRole("checkbox", { name: "Ya compré los tiquetes" }).check();
  await page.getByLabel("Ciudad a la que llegas").fill("Miami");
  await page.getByLabel("Ciudad de donde regresas").fill("Orlando");
  await page.getByLabel("Ciudades que vas a visitar").fill("Miami, Orlando");
  await page.locator("#tripEndDate").fill("2027-06-10");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#tripEndDate-error")).toHaveText("El regreso debe ser después de la ida.");
  await page.locator("#tripEndDate").fill("2027-06-20");
  await expect.poll(() => saved.stayLengthDays).toBe(5);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde te vas a quedar?" })).toBeVisible();
});

test("the hotel can be the contact and only its phone is asked", async ({ page }) => {
  const saved = await openDossier(page, "contacto-eeuu", {
    ...SCANNED,
    stayType: "hotel",
    stayName: "Hotel Sol",
    usStreet: "100 Ocean Dr",
    usCity: "Miami",
    usState: "FL",
  });
  await page.getByRole("button", { name: "No, o prefiero poner mi hotel" }).click();
  await expect(page.getByText("ponemos tu hotel")).toBeVisible();
  await expect(page.locator("#usContactName")).toHaveCount(0);
  await page.getByLabel("Teléfono del hotel donde te quedas").fill("+1 305 555 0100");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/familia/);
  expect(saved).toMatchObject({
    usContactName: "Hotel Sol",
    usContactRelationship: "hotel",
    usContactState: "FL",
    usContactEmail: "DOES_NOT_APPLY",
  });
});

test("a first trip is one answer, and an earlier visa opens its own screen", async ({ page }) => {
  const saved = await openDossier(page, "viajes-anteriores", {}, "titular", SCANNED);
  await expect(page.getByRole("button", { name: "No, sería mi primera vez" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Tuve visa, pero no viajé" }).click();
  await page.locator("#visaRefused").getByRole("button", { name: "No" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Tu última visa americana" })).toBeVisible();
  await page.getByLabel("Fecha en que te la dieron").fill("2015-03-10");
  await page.getByRole("button", { name: "No lo sé" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/contacto-eeuu/);
  expect(saved).toMatchObject({
    beenToUs: "no",
    hadUsVisa: "yes",
    visaSameType: "yes",
    visaSameCountry: "yes",
    visaTenPrinted: "yes",
    visaLost: "no",
    visaCancelled: "no",
  });
});

test("the preselected first trip is saved when continuing", async ({ page }) => {
  const saved = await openDossier(page, "viajes-anteriores", {}, "titular", SCANNED);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/contacto-eeuu/);
  expect(saved).toMatchObject({ beenToUs: "no", hadUsVisa: "no", visaRefused: "no" });
});
