import path from "node:path";
import { expect, test } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

// The specimen is fictional (ICAO "Utopia") and is framed for the phone viewport.
test.use({
  permissions: ["camera"],
  launchOptions: {
    executablePath: process.env.E2E_CHROMIUM,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${path.resolve("tests/fixtures/passport-specimen-camera.mjpeg")}`,
    ],
  },
});

test("the camera reads the framed passport by itself", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "The camera fixture is framed for the phone viewport");
  await grantPermanentE2eSession(page);
  await page.goto("/pasaporte");
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly a tratar los datos sensibles/ }).check();
  await page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" }).click();
  await expect(page.getByRole("status")).toHaveText("Listo, lo leímos", { timeout: 25_000 });
  await expect(page.getByRole("heading", { name: "¿Leímos bien tu pasaporte?" })).toBeVisible();
  await expect(page.locator(".pp-row-value").first()).toHaveText("ERIKSSON");
  await expect(page.locator(".pp-row-value").nth(2)).toHaveText("LB989023");
});

test("a tilted photo with a shadow is read from the gallery", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.goto("/pasaporte");
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly a tratar los datos sensibles/ }).check();
  await page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" }).click();
  await page.getByLabel("Foto del pasaporte", { exact: true }).setInputFiles("tests/fixtures/passport-specimen-tilted.jpg");
  await expect(page.getByRole("heading", { name: "¿Leímos bien tu pasaporte?" })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".pp-row-value").nth(2)).toHaveText("LB989023");
});
