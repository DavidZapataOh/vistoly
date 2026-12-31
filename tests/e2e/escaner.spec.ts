import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test("scanner consul helper expands as a disclosure", async ({ page }) => {
  await page.goto("/escaner");
  const summary = page.locator("details.vk-disclosure summary", { hasText: "cónsul" });
  await expect(summary).toBeVisible();
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  await summary.click();
  await expect(summary).toHaveAttribute("aria-expanded", "true");
});

async function choose(page: Page, label: string) {
  await page.getByRole("button", { name: new RegExp(label) }).click();
}

async function continueStep(page: Page) {
  await page.getByRole("button", { name: /Continuar|Ver mi diagnóstico/ }).click();
}

async function completeScan(page: Page) {
  await choose(page, "Turismo o vacaciones");
  await continueStep(page);

  await expect(page.getByRole("heading", { name: "¿Cuánto tiempo planeas quedarte?" })).toBeVisible();
  await page.getByRole("button", { name: /1 a 2 semanas/ }).click();
  await expect(page.getByText("12 días")).toBeVisible();
  await page.locator('input[type="range"]').fill("14");
  await expect(page.getByText("14 días")).toBeVisible();
  await continueStep(page);

  await choose(page, "Solo o sola");
  await continueStep(page);
  await choose(page, "Empleado con contrato");
  await continueStep(page);
  await choose(page, "2 a 5 años");
  await continueStep(page);
  await choose(page, "Yo con mis ingresos");
  await continueStep(page);

  await expect(page.getByRole("heading", { name: "¿Qué te hace volver después del viaje?" })).toBeVisible();
  await choose(page, "Trabajo o negocio activo");
  await choose(page, "Familia o hijos en Colombia");
  await continueStep(page);

  await choose(page, "Latinoamérica o el Caribe");
  await continueStep(page);
  await choose(page, "Es mi primera vez aplicando");
  await page.getByRole("button", { name: /Ver mi diagnóstico/ }).click();
}

test("signed-in scanner says answers are saved to the account", async ({ page }) => {
  await grantPermanentE2eSession(page, true);
  await page.goto("/escaner");
  await expect(page.getByText("Tus respuestas se guardan en tu cuenta.")).toBeVisible();
  await expect(page.getByText("Tus respuestas se quedan en este navegador hasta que decidas guardarlas.")).toHaveCount(0);
});

test("full 9-step scan reaches the editorial diagnostic", async ({ page }) => {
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
  await expect(page.getByText("Paso 1 de 9")).toBeVisible();
  await expect(page.getByText("Tus respuestas se quedan en este navegador hasta que decidas guardarlas.")).toBeVisible();
  await expect(page.getByText("Tu Termómetro")).toHaveCount(0);
  await completeScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  await expect(page.locator("h1.scan-verdict-title")).toBeVisible();
  await expect(page.getByText("Cómo leería tu perfil un cónsul")).toBeVisible();
  await expect(page.getByText("Propósito del viaje")).toBeVisible();
  await expect(page.getByText("Arraigo en Colombia")).toBeVisible();
  await expect(page.getByText("Solvencia financiera")).toBeVisible();
  await expect(page.getByText("Historial y coherencia")).toBeVisible();
  await expect(page.getByText("Qué podría preguntarte el cónsul y cómo dejarlo claro")).toBeVisible();
  await expect(page.getByText("Cómo dejarlo claro:")).toHaveCount(3);
  await expect(page.getByRole("link", { name: /Empezar mi trámite/ })).toHaveAttribute(
    "href",
    "/cuenta?next=/expediente",
  );
  await expect(page.getByRole("link", { name: "Guardar mi diagnóstico" })).toHaveAttribute(
    "href",
    "/cuenta?next=/resultado",
  );
  const body = await page.locator("main").innerText();
  expect(body).not.toMatch(/%/);
  expect(body.toLowerCase()).not.toContain("aprobación");
  expect(body.toLowerCase()).toMatch(/sólido|por aclarar|punto sensible/);
  expect(writes).toEqual([]);
});

test("Q2 duration chips and slider stay in sync", async ({ page }) => {
  await page.goto("/escaner");
  await choose(page, "Turismo o vacaciones");
  await continueStep(page);
  await page.getByRole("button", { name: /Más de 1 mes/ }).click();
  await expect(page.getByText("45 días")).toBeVisible();
  await expect(page.getByText("Estancia larga: el cónsul preguntará por tu arraigo")).toBeVisible();
  await page.locator('input[type="range"]').fill("8");
  await expect(page.getByText("8 días")).toBeVisible();
  await expect(page.getByRole("button", { name: /1 a 2 semanas/ })).toHaveAttribute("aria-pressed", "true");
});

test("Q7 allows multi-select ties", async ({ page }) => {
  await page.goto("/escaner");
  await choose(page, "Turismo o vacaciones");
  await continueStep(page);
  await continueStep(page);
  await choose(page, "Solo o sola");
  await continueStep(page);
  await choose(page, "Empleado con contrato");
  await continueStep(page);
  await choose(page, "2 a 5 años");
  await continueStep(page);
  await choose(page, "Yo con mis ingresos");
  await continueStep(page);

  const work = page.getByRole("button", { name: /Trabajo o negocio activo/ });
  const family = page.getByRole("button", { name: /Familia o hijos en Colombia/ });
  await work.click();
  await family.click();
  await expect(work).toHaveAttribute("aria-pressed", "true");
  await expect(family).toHaveAttribute("aria-pressed", "true");
  await family.click();
  await expect(family).toHaveAttribute("aria-pressed", "false");
});

test("reloading mid-scan resumes on the same question", async ({ page }) => {
  await page.goto("/escaner");
  await choose(page, "Turismo o vacaciones");
  await continueStep(page);
  await continueStep(page);
  await expect(page.getByRole("heading", { name: "¿Con quién vas a viajar?" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "¿Con quién vas a viajar?" })).toBeVisible();
});

test("incomplete resultado shows an empty state instead of crashing", async ({ page }) => {
  await page.goto("/resultado");
  await expect(page.getByRole("heading", { name: "Todavía no hay un diagnóstico completo" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Empezar el diagnóstico/ })).toHaveAttribute("href", "/escaner");
});

test("resultado loads a saved server diagnosis when local storage is empty", async ({ page }) => {
  await page.route("**/api/scan/answers", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        answers: {
          purpose: "tourism",
          durationDays: 12,
          companion: "solo",
          occupation: "employed",
          tenure: "2y_5y",
          funding: "self",
          ties: ["work"],
          travelHistory: "latam",
          visaHistory: "first",
        },
      }),
    });
  });
  await page.goto("/resultado");
  await expect(page.getByRole("heading", { name: "Todavía no hay un diagnóstico completo" })).toHaveCount(0);
  await expect(page.getByText("Diagnóstico listo")).toBeVisible();
});

test("scanner and result have no horizontal overflow or console errors", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/escaner");
  const scanOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scanOverflow.scrollWidth).toBeLessThanOrEqual(scanOverflow.clientWidth);

  await completeScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  const resultOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(resultOverflow.scrollWidth).toBeLessThanOrEqual(resultOverflow.clientWidth);
  expect(errors).toEqual([]);
  expect(["desktop", "mobile"]).toContain(testInfo.project.name);
});
