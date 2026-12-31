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

const reprogrammed = {
  id: "sub-1",
  groupId: "group-1",
  status: "rescheduled",
  mode: "alert_only",
  needsAsc: true,
  scheduleId: "12345678",
  currentAppointmentDate: "2027-03-15",
  targetMinDate: "2027-01-10",
  targetMaxDate: "2027-09-01",
  lastCheckedAt: "2026-12-31T12:00:00Z",
  lastVerifiedDate: "2027-03-15",
  pendingSlotDate: null,
};

test("a verified change shows both dates and opens the pending charge", async ({ page }) => {
  await page.route("**/api/radar", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        groupId: "group-1",
        radarPaidAt: null,
        subscription: reprogrammed,
        previousAppointmentDate: "2027-11-20",
        pendingPayment: { amountCop: 100000 },
        events: [],
        mandateActive: true,
      }),
    });
  });
  let attempts = 0;
  await page.route("**/api/radar/payment", async (route) => {
    attempts += 1;
    await route.fulfill(
      attempts === 1
        ? { status: 503, contentType: "application/json", body: JSON.stringify({ error: "El pago no está disponible en este momento." }) }
        : { status: 200, contentType: "application/json", body: JSON.stringify({ checkoutUrl: "/terminos?pago=radar" }) },
    );
  });

  await page.goto("/radar");
  await expect(page.getByRole("heading", { name: "250 días antes" })).toBeVisible();
  await expect(page.locator(".radar-diff")).toContainText("20 de noviembre de 2027");
  await expect(page.locator(".radar-diff")).toContainText("15 de marzo de 2027");
  await expect(page.locator(".vk-step.current")).toContainText("Te avisamos");

  const pay = page.getByRole("button", { name: "Pagar COP 100.000" });
  await pay.click();
  await expect(page.locator(".radar-error")).toHaveText("El pago no está disponible en este momento.");
  await pay.click();
  await expect(page).toHaveURL(/pago=radar/);
});
