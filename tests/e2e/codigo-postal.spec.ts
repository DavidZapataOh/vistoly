import { expect, test } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test("the postal code can stay blank", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.goto("/expediente/direccion-contacto?pregunta=homePostal");
  await expect(page.getByRole("heading", { name: "Código postal" })).toBeVisible();
  await expect(page.getByText("Si no lo sabes, déjalo en blanco.")).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${test.info().project.name}.png` });
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Recibes cartas y paquetes en tu casa?" })).toBeVisible();
});
