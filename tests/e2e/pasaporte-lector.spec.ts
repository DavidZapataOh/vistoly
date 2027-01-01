import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test.use({ launchOptions: { executablePath: process.env.E2E_CHROMIUM } });

const PHOTO = "tests/fixtures/passport-specimen-tilted.jpg";

async function authorize(page: Page) {
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly a tratar los datos sensibles/ }).check();
  await page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" }).click();
}

// A new account is a first visit: nothing is saved in the browser yet.
test("the reader starts to load before the camera opens", async ({ page }) => {
  await grantPermanentE2eSession(page);
  const files: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/ocr/")) files.push(new URL(request.url()).pathname);
  });
  await page.goto("/pasaporte");
  await expect.poll(() => files.some((file) => file.includes("traineddata")), { timeout: 20_000 }).toBe(true);
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).toBeVisible();
});

test("a slow first visit says that the reader is getting ready, and then reads", async ({ page }) => {
  await grantPermanentE2eSession(page);
  let release: () => void = () => undefined;
  const slow = new Promise<void>((resolve) => (release = resolve));
  await page.context().route("**/ocr/**", async (route) => {
    await slow;
    await route.continue();
  });
  await page.goto("/pasaporte");
  await authorize(page);
  await page.getByLabel("Foto del pasaporte", { exact: true }).setInputFiles(PHOTO);
  await expect(page.getByText("Preparando el lector")).toBeAttached();
  release();
  await expect(page.getByRole("heading", { name: "¿Leímos bien tu pasaporte?" })).toBeVisible({ timeout: 30_000 });
});

test("a reader that does not arrive is not blamed on the photo, and the next try works", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.context().route("**/ocr/**", (route) => route.abort());
  await page.goto("/pasaporte");
  await authorize(page);
  await page.getByLabel("Foto del pasaporte", { exact: true }).setInputFiles(PHOTO);
  await expect(page.getByRole("heading", { name: "El lector no cargó" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("No pudimos leerlo")).toHaveCount(0);
  await page.context().unroute("**/ocr/**");
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await page.getByLabel("Foto del pasaporte", { exact: true }).setInputFiles(PHOTO);
  await expect(page.getByRole("heading", { name: "¿Leímos bien tu pasaporte?" })).toBeVisible({ timeout: 30_000 });
});

test("a file that arrives broken also ends with an answer", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.context().route("**/ocr/*.traineddata*", (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/pasaporte");
  await authorize(page);
  await page.getByLabel("Foto del pasaporte", { exact: true }).setInputFiles(PHOTO);
  await expect(page.getByRole("heading", { name: "El lector no cargó" })).toBeVisible({ timeout: 60_000 });
});

// Only the digits nobody is asked for are covered, so the rest is enough.
test("a dark photo with a stain over the last digits is read", async ({ page }) => {
  await grantPermanentE2eSession(page);
  await page.goto("/pasaporte");
  await authorize(page);
  await page.getByLabel("Foto del pasaporte", { exact: true }).setInputFiles("tests/fixtures/passport-specimen-stained.jpg");
  await expect(page.getByRole("heading", { name: "¿Leímos bien tu pasaporte?" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".pp-row-value").first()).toHaveText("ERIKSSON");
  await expect(page.locator(".pp-row-value").nth(1)).toHaveText("ANNA MARIA");
  await expect(page.locator(".pp-row-value").nth(2)).toHaveText("LB989023");
});
