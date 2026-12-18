import { expect, test } from "@playwright/test";

test("opening /escaner does not ask for personal data", async ({ page }) => {
  const response = await page.goto("/escaner");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: /diagnóstico gratis/i })).toBeVisible();
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
  await expect(page.locator('input[name="passport"], input[name="pasaporte"]')).toHaveCount(0);
  await expect(page.getByLabel(/pasaporte|nombre|correo/i)).toHaveCount(0);
});

test("expired magic link shows a clear error and a resend action", async ({ page }) => {
  await page.goto("/cuenta?error=expired");
  await expect(page.getByRole("status")).toContainText("venció");
  await expect(page.getByRole("button", { name: /pedir otro enlace/i })).toBeVisible();
});

test("account page offers email and Google without losing the scanner path", async ({ page }) => {
  await page.goto("/cuenta?next=/escaner");
  await expect(page.getByLabel("Tu correo")).toBeVisible();
  await expect(page.getByRole("button", { name: /continuar con google/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /volver al diagnóstico/i })).toHaveAttribute(
    "href",
    "/escaner",
  );
});
