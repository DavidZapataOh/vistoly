import { expect, test } from "@playwright/test";
import { openDossier, TRAVELER } from "../helpers/open-dossier";

const SCANNED = {
  surnames: "GOMEZ RUIZ",
  givenNames: "ANA MARIA",
  sex: "F",
  birthDate: "1990-04-12",
  nationality: "COL",
  passportNumber: "AX123456",
  passportExpiryDate: "2032-08-20",
  passportIssueCountry: "COL",
};

test("a scanned passport is confirmed, and the proposed issue date is saved", async ({ page }) => {
  const saved = await openDossier(page, "pasaporte-personal", SCANNED);
  await expect(page.getByRole("heading", { name: "Revisa los datos de tu pasaporte" })).toBeVisible();
  await expect(page.getByText("20 ago 2022")).toBeVisible();
  await expect(page.getByText("Compárala con tu pasaporte")).toBeVisible();
  expect(saved.passportIssueDate).toBeUndefined();
  await page.getByRole("button", { name: "Está bien" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde sacaste el pasaporte?" })).toBeVisible();
  expect(saved.passportIssueDate).toBe("2022-08-20");
});

test("the owner finds the scan from the dossier menu, and comes back to the dossier", async ({ page }) => {
  await openDossier(page, "", {});
  // The link carries the traveler once the dossier loads, and that is the one people open.
  await page.locator('a.ex-chapter[href*="viajero="]').filter({ hasText: "Pasaporte y datos personales" }).click();
  await expect(page).toHaveURL(/viajero=/);
  const scan = page.getByRole("link", { name: "Escanear mi pasaporte" });
  await expect(scan).toBeVisible();
  await page.getByLabel("Número de pasaporte").fill("AX1");
  await expect(scan).toBeVisible();
  await page.route("**/api/vault/passport", (route) => route.fulfill({ json: { ok: true } }));
  await scan.click();
  await expect(page).toHaveURL(/\/pasaporte$/);
  await page.getByRole("button", { name: /a mano/ }).click();
  await page.getByLabel("Apellidos").fill("GOMEZ RUIZ");
  await page.getByLabel("Nombres").fill("ANA MARIA");
  await page.getByLabel("Número de pasaporte").fill("AX123456");
  await page.getByLabel("Fecha de nacimiento").fill("1990-04-12");
  await page.getByLabel("Fecha de vencimiento").fill("2032-08-20");
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await page.getByRole("link", { name: "Seguir con mi expediente" }).click();
  await expect(page).toHaveURL(/\/expediente\/pasaporte-personal/);
});

test("a companion does not get the scan, which is saved for the owner", async ({ page }) => {
  await openDossier(page, `pasaporte-personal?viajero=${TRAVELER}`, {}, "acompanante");
  await expect(page.getByLabel("Apellidos")).toBeVisible();
  await expect(page.getByRole("link", { name: "Escanear mi pasaporte" })).toHaveCount(0);
});

test("Corregir opens the passport as a form and it stays open while typing", async ({ page }) => {
  const saved = await openDossier(page, "pasaporte-personal", SCANNED);
  await page.getByRole("button", { name: "Corregir" }).click();
  await expect(page.locator("#passportIssueDate")).toHaveValue("2022-08-20");
  await page.getByLabel("Apellidos").fill("GOMEZ PEREZ");
  await expect(page.getByLabel("Apellidos")).toBeVisible();
  await expect.poll(() => saved.surnames).toBe("GOMEZ PEREZ");
});

test("contact starts with the account email and stores unchecked boxes as no", async ({ page }) => {
  const saved = await openDossier(page, "direccion-contacto?pregunta=primaryPhone", SCANNED);
  await expect(page.locator("#email")).toHaveValue("ana@correo.co");
  await page.locator("#primaryPhone").fill("300 123 4567");
  await page.getByRole("checkbox", { name: "Usé otro correo en los últimos 5 años" }).check();
  await page.getByLabel("¿Cuál correo?").fill("Ana_Vieja@correo.co");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Tus redes sociales" })).toBeVisible();
  expect(saved).toMatchObject({
    email: "ana@correo.co",
    usedOtherPhone: "no",
    usedOtherEmail: "yes",
    otherEmails: "Ana_Vieja@correo.co",
  });
});

test("social media needs a user name or an explicit no", async ({ page }) => {
  const saved = await openDossier(page, "direccion-contacto?pregunta=socialInstagram", SCANNED);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByText("Escribe al menos una red o marca que no usas.")).toBeVisible();
  await page.getByLabel("Instagram").fill("ana_gomez");
  await expect.poll(() => saved.usesSocialMedia).toBe("yes");
  await page.getByRole("checkbox", { name: "No uso redes sociales" }).check();
  await expect.poll(() => saved.usesSocialMedia).toBe("no");
  expect(saved.socialInstagram).toBe("");
  await expect(page.getByRole("heading", { name: "Tus redes sociales" })).toBeVisible();
});
