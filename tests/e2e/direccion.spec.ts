import { expect, test } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test("the postal code can stay blank", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.goto("/expediente/direccion-contacto?pregunta=homePostal");
  await expect(page.getByLabel("Código postal")).toBeVisible();
  await expect(page.getByText("Si no lo sabes, déjalo en blanco.")).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${test.info().project.name}.png` });
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#homeStreet-error")).toBeVisible();
  await expect(page.locator("#homePostal-error")).toHaveCount(0);
});

test("the mailing address opens only when it is different from home", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.goto("/expediente/direccion-contacto");
  const same = page.getByRole("checkbox", { name: "Esta es también mi dirección de correspondencia" });
  await expect(same).toBeChecked();
  await expect(page.locator("#mailingStreet")).toHaveCount(0);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-same-${test.info().project.name}.png`, fullPage: true });
  await same.uncheck();
  await page.locator("#mailingStreet").fill("Carrera 1 # 2-3");
  await expect(page.locator("#homeStreet")).toHaveValue("");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-other-${test.info().project.name}.png`, fullPage: true });
  await same.check();
  await expect(page.locator("#mailingStreet")).toHaveCount(0);
});
