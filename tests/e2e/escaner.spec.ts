import { expect, test, type Page } from "@playwright/test";

async function answer(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
}

async function completeScan(page: Page, days = "15 días") {
  await answer(page, "Turismo");
  await finishScan(page, days);
}

async function finishScan(page: Page, days = "15 días") {
  await answer(page, "Nunca");
  await answer(page, "Trabajo como empleado");
  await answer(page, "Más de 3 años");
  await answer(page, "Menos de 2 millones");
  await answer(page, "Yo");
  await answer(page, days);
  await answer(page, "Nunca");
  await answer(page, "Mi trabajo");
  await answer(page, "Hotel");
}

test("full scan reaches a word-only thermometer result", async ({ page }) => {
  await page.goto("/escaner");
  await completeScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  await expect(page.getByText("Arraigo")).toBeVisible();
  await expect(page.getByText("Finanzas")).toBeVisible();
  await expect(page.getByText("Coherencia")).toBeVisible();
  await expect(page.getByText("Plan de viaje")).toBeVisible();
  const body = await page.locator("main").innerText();
  expect(body).not.toMatch(/%/);
  expect(body.toLowerCase()).not.toContain("aprobación");
  expect(body).toMatch(/Sólido|Mejorable|Revisar/);
});

test("a contradiction shows Dejarlo claro with the consul question and source", async ({ page }) => {
  await page.goto("/escaner");
  await answer(page, "Turismo");
  await answer(page, "Nunca");
  await answer(page, "Trabajo como empleado");
  await answer(page, "Más de 3 años");
  await answer(page, "Menos de 2 millones");
  await answer(page, "Yo");
  await answer(page, "45 días");
  await expect(page.getByRole("status")).toContainText("Esto no cuadra");
  await page.getByRole("button", { name: "Dejarlo claro" }).click();
  await expect(page.getByRole("status")).toContainText("¿Cómo cubres más de 30 días");
  await expect(page.getByRole("status")).toContainText("Fuente:");
});

test("reloading mid-scan resumes on the same card", async ({ page }) => {
  await page.goto("/escaner");
  await answer(page, "Turismo");
  await answer(page, "Nunca");
  await expect(page.getByRole("heading", { name: "¿A qué te dedicas hoy en Colombia?" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "¿A qué te dedicas hoy en Colombia?" })).toBeVisible();
});

test("ten questions run locally with no consent interruption or server writes", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (
      request.method() === "POST" &&
      (url.includes("/api/scan/answers") || url.includes("/api/consent"))
    ) {
      writes.push(url);
    }
  });

  await page.goto("/escaner");
  await expect(page.getByText("Tus respuestas se quedan en este navegador hasta que decidas guardarlas.")).toBeVisible();
  await expect(page.getByText("¿Quieres guardar tu avance en Vistoly?")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sí, guardar mi avance" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "No, continuar sin guardar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Acepto el tratamiento de datos personales" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Seguir solo en este teléfono" })).toHaveCount(0);

  await completeScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  await expect(page.getByRole("link", { name: "Guardar mi diagnóstico" })).toHaveAttribute(
    "href",
    "/cuenta?next=/resultado",
  );
  await expect(page.getByRole("link", { name: "Continuar con el plan" })).toHaveAttribute(
    "href",
    "/checkout",
  );

  const draft = await page.evaluate(() => window.localStorage.getItem("vistoly.scan.v1"));
  expect(draft).toContain("turismo");
  expect(draft).toContain('"personalConsent":null');
  expect(draft).toContain('"sensitiveConsent":false');
  expect(writes).toEqual([]);
});

test("scanner and result have no horizontal overflow", async ({ page }, testInfo) => {
  await page.goto("/escaner");
  const scanOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scanOverflow.scrollWidth).toBeLessThanOrEqual(scanOverflow.clientWidth);

  await answer(page, "Turismo");
  await expect(page.getByText("¿Quieres guardar tu avance en Vistoly?")).toHaveCount(0);
  const consentOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(consentOverflow.scrollWidth).toBeLessThanOrEqual(consentOverflow.clientWidth);

  await finishScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  const resultOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(resultOverflow.scrollWidth).toBeLessThanOrEqual(resultOverflow.clientWidth);
  expect(["desktop", "mobile"]).toContain(testInfo.project.name);
});
