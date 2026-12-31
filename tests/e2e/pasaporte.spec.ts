import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test.beforeEach(async ({ page }) => {
  await grantPermanentE2eSession(page);
});

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

test("passport consent leads to manual entry without sending an image", async ({ page }) => {
  const imageRequests: string[] = [];
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("request", (request) => {
    const url = request.url();
    const postData = request.postData() ?? "";
    if (
      request.method() !== "GET" &&
      (postData.includes("imageBase64") ||
        postData.includes("data:image") ||
        url.includes("/api/vault/passport/vision"))
    ) {
      imageRequests.push(url);
    }
  });

  await page.goto("/pasaporte");
  await expect(page.getByRole("heading", { name: "Antes de leer tu pasaporte" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" })).toBeDisabled();
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Escribir los datos a mano" }).click();
  await expect(page.getByRole("heading", { name: "Escribe los datos de tu pasaporte" })).toBeVisible();
  await page.getByLabel("Apellidos").fill("ERIKSSON");
  await page.getByLabel("Nombres").fill("ANNA MARIA");
  await page.getByLabel("Número de pasaporte").fill("L898902C3");
  await page.getByLabel("Fecha de nacimiento").fill("1974-08-12");
  await page.getByLabel("Fecha de vencimiento").fill("2032-04-15");
  await assertNoHorizontalOverflow(page);
  expect(imageRequests).toEqual([]);
  expect(
    consoleErrors.filter((text) => !/favicon|Download the React DevTools|503 \(Service Unavailable\)/i.test(text)),
  ).toEqual([]);
});

test("authorizing opens the scan step and a failed gallery read asks for a clearer photo", async ({
  page,
}) => {
  const imageRequests: string[] = [];
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("request", (request) => {
    const postData = request.postData() ?? "";
    if (request.method() !== "GET" && (postData.includes("imageBase64") || postData.includes("data:image"))) {
      imageRequests.push(request.url());
    }
  });

  await page.goto("/pasaporte");
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly a tratar los datos sensibles/ }).check();
  await page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" }).click();
  await expect(page.getByRole("heading", { name: "Escanea tu pasaporte" })).toBeAttached();
  await expect(page.getByRole("heading", { name: "No encontramos una cámara" }).or(page.getByRole("heading", { name: "Activa la cámara" }))).toBeVisible();
  await assertNoHorizontalOverflow(page);

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: "pasaporte.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.getByRole("heading", { name: "No pudimos leerlo" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toBeVisible();
  expect(imageRequests).toEqual([]);
  expect(
    consoleErrors.filter(
      (text) =>
        !/favicon|Download the React DevTools|getUserMedia|Permission|503 \(Service Unavailable\)|401 \(Unauthorized\)/i.test(
          text,
        ),
    ),
  ).toEqual([]);
});

const SPECIMEN_ROWS = ["ERIKSSON", "ANNA MARIA", "LB989023", "UTO", "12 AGO 1984", "Femenino", "15 ABR 2032"];

test("a clear gallery photo is read on the device, without any other server", async ({ page }) => {
  const otherHosts: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.hostname !== "127.0.0.1") otherHosts.push(url.hostname);
  });
  await page.goto("/pasaporte");
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly a tratar los datos sensibles/ }).check();
  await page.getByRole("button", { name: "Autorizo y escaneo mi pasaporte" }).click();
  await page.locator('input[type="file"]').setInputFiles("tests/fixtures/passport-specimen.jpg");
  await expect(page.getByRole("heading", { name: "¿Leímos bien tu pasaporte?" })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".pp-row-value")).toHaveText(SPECIMEN_ROWS);
  await assertNoHorizontalOverflow(page);
  expect(otherHosts).toEqual([]);
});
