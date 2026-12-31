import { expect, test } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test.beforeEach(async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.route("**/api/radar", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unexpected" }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        groupId: "group-1",
        radarPaidAt: null,
        subscription: null,
        events: [],
        mandateActive: false,
      }),
    });
  });
});

test("radar blocks blank fields, bad dates, an inverted range, and an unchecked mandate", async ({ page }) => {
  await page.goto("/radar");
  await expect(page.getByRole("heading", { name: "Vigila un cupo más cercano" })).toBeVisible();
  await expect(page.getByText("Supabase no está configurado")).toHaveCount(0);
  await expect(page.locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(page.getByLabel("Desde")).toHaveAttribute("placeholder", "dd/mm/aaaa");
  await expect(page.getByLabel("Desde")).toHaveAttribute("lang", "es-CO");

  await page.getByRole("button", { name: "Activar radar" }).click();
  await expect(page.locator(".radar-error")).toContainText("Completa");

  await page.getByLabel("Fecha actual de la cita").fill("31/02/2027");
  await page.getByLabel("Número de programación AIS").fill("12345678");
  await page.getByLabel("Desde").fill("10/01/2027");
  await page.getByLabel("Hasta").fill("01/05/2027");
  await page.getByLabel("Correo de AIS").fill("viajero@correo.com");
  await page.getByLabel("Contraseña de AIS").fill("AisSecret!99");
  await page.getByRole("button", { name: "Activar radar" }).click();
  await expect(page.locator(".radar-error")).toContainText("dd/mm/aaaa");

  await page.getByLabel("Fecha actual de la cita").fill("15/06/2027");
  await page.getByLabel("Desde").fill("01/05/2027");
  await page.getByLabel("Hasta").fill("10/01/2027");
  await page.getByRole("button", { name: "Activar radar" }).click();
  await expect(page.locator(".radar-error")).toContainText("Desde");

  await page.getByLabel("Desde").fill("10/01/2027");
  await page.getByLabel("Hasta").fill("01/05/2027");
  await page.getByRole("button", { name: "Activar radar" }).click();
  await expect(page.locator(".radar-error")).toContainText("mandato");
  await expect(page.locator('input[type="checkbox"]')).not.toBeChecked();

  await page.reload();
  await expect(page.locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(page.getByLabel("Desde")).toHaveValue("");
});
